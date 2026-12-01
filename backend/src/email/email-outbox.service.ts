import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { EMAIL_PROVIDER, type EmailMessage, type EmailProvider } from './email-provider.js';

type ClaimedEmail = {
  id: string;
  recipient: string;
  subject: string;
  payload: { text?: string; html?: string };
  attempts: number;
  max_attempts: number;
  category: 'SECURITY' | 'NOTIFICATION';
};

@Injectable()
export class EmailOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailOutboxService.name);
  private timer?: NodeJS.Timeout;
  private processing = false;
  private stopping = false;
  private pollIntervalMs = 5000;
  private pollFailures = 0;

  constructor(
    private readonly database: DatabaseService,
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider,
  ) {}

  onModuleInit(): void {
    this.pollIntervalMs = this.positiveInteger(process.env.EMAIL_OUTBOX_POLL_MS, 5000, 60000);
    void this.drain();
  }

  onModuleDestroy(): void {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
  }

  async enqueue(message: EmailMessage): Promise<string> {
    const result = await this.database.query<{ id: string }>(
      `INSERT INTO public.email_outbox (recipient, subject, payload, category)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING id`,
      [message.to, message.subject, JSON.stringify({ text: message.text, html: message.html }), message.category ?? 'NOTIFICATION'],
    );
    return result.rows[0].id;
  }

  private async drain(): Promise<void> {
    if (this.processing || this.stopping) return;
    this.processing = true;
    let nextDelay = this.pollIntervalMs;
    try {
      await this.failExpiredExhaustedJobs();
      const claimed = await this.claimBatch();
      for (const item of claimed) await this.deliver(item);
      if (this.pollFailures > 0) this.logger.log('Email outbox polling recovered');
      this.pollFailures = 0;
    } catch (error) {
      this.pollFailures += 1;
      const exponentialDelay = Math.min(
        this.pollIntervalMs * 2 ** Math.min(this.pollFailures, 5),
        60_000,
      );
      nextDelay = Math.round(exponentialDelay * (0.8 + Math.random() * 0.4));
      this.logger.error(
        `Outbox poll failed (${this.errorCode(error)}); retrying in ${Math.ceil(nextDelay / 1000)}s`,
      );
    } finally {
      this.processing = false;
      if (!this.stopping) {
        this.timer = setTimeout(() => void this.drain(), nextDelay);
        this.timer.unref();
      }
    }
  }

  private async failExpiredExhaustedJobs(): Promise<void> {
    await this.database.query(
      `UPDATE public.email_outbox
       SET status = 'FAILED', payload = '{}'::jsonb, locked_until = NULL,
           last_error = 'RETRY_LIMIT_REACHED', updated_at = now()
       WHERE status = 'SENDING' AND attempts >= max_attempts AND locked_until < now()`,
    );
  }

  private claimBatch(): Promise<ClaimedEmail[]> {
    return this.database.withTransaction(async (client: PoolClient) => {
      const result = await client.query<ClaimedEmail>(
        `WITH due AS (
           SELECT id
           FROM public.email_outbox
           WHERE attempts < max_attempts
             AND available_at <= now()
             AND (status = 'PENDING' OR (status = 'SENDING' AND locked_until < now()))
           ORDER BY CASE category WHEN 'SECURITY' THEN 0 ELSE 1 END,
                    available_at, created_at
           FOR UPDATE SKIP LOCKED
           LIMIT 10
         )
         UPDATE public.email_outbox AS queued
         SET status = 'SENDING',
             attempts = queued.attempts + 1,
             locked_until = now() + interval '1 minute',
             updated_at = now()
         FROM due
         WHERE queued.id = due.id
         RETURNING queued.id, queued.recipient, queued.subject, queued.payload,
                   queued.attempts, queued.max_attempts, queued.category`,
      );
      return result.rows;
    });
  }

  private async deliver(item: ClaimedEmail): Promise<void> {
    try {
      if (item.category !== 'SECURITY' && await this.notificationQuotaIsNear()) {
        await this.deferUntilUtcMidnight(item.id);
        return;
      }
      const text = item.payload.text;
      if (typeof text !== 'string' || !text) throw new Error('INVALID_PAYLOAD');
      const providerMessageId = await this.provider.send({
        to: item.recipient,
        subject: item.subject,
        text,
        html: item.payload.html,
        idempotencyKey: item.id,
      });
      await this.database.query(
        `UPDATE public.email_outbox
         SET status = 'SENT', payload = '{}'::jsonb, locked_until = NULL,
             provider_message_id = $2, last_error = NULL, sent_at = now(), updated_at = now()
         WHERE id = $1`,
        [item.id, providerMessageId ?? null],
      );
    } catch (error) {
      const exhausted = item.attempts >= item.max_attempts;
      const waitSeconds = Math.min(15 * 2 ** Math.max(0, item.attempts - 1), 3600);
      await this.database.query(
        `UPDATE public.email_outbox
         SET status = $2,
             payload = CASE WHEN $2 = 'FAILED' THEN '{}'::jsonb ELSE payload END,
             available_at = CASE WHEN $2 = 'PENDING' THEN now() + ($3 * interval '1 second') ELSE available_at END,
             locked_until = NULL,
             last_error = $4,
             updated_at = now()
         WHERE id = $1`,
        [item.id, exhausted ? 'FAILED' : 'PENDING', waitSeconds, this.errorCode(error)],
      );
      this.logger.warn(`Email delivery attempt ${item.attempts}/${item.max_attempts} failed (${this.errorCode(error)})`);
    }
  }

  private async notificationQuotaIsNear(): Promise<boolean> {
    const dailyLimit = this.positiveInteger(process.env.RESEND_DAILY_EMAIL_LIMIT, 100, 10000);
    const securityReserve = Math.min(
      this.positiveInteger(process.env.RESEND_SECURITY_RESERVE, 10, 1000),
      Math.max(0, dailyLimit - 1),
    );
    const notificationLimit = Math.max(0, dailyLimit - securityReserve);
    const result = await this.database.query<{ sent_today: string }>(
      `SELECT count(*)::text AS sent_today
       FROM public.email_outbox
       WHERE status = 'SENT'
         AND sent_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`,
    );
    return Number(result.rows[0]?.sent_today ?? 0) >= notificationLimit;
  }

  private async deferUntilUtcMidnight(id: string): Promise<void> {
    await this.database.query(
      `UPDATE public.email_outbox
       SET status = 'PENDING', locked_until = NULL,
           available_at = ((date_trunc('day', now() AT TIME ZONE 'UTC') + interval '1 day') AT TIME ZONE 'UTC'),
           updated_at = now()
       WHERE id = $1`,
      [id],
    );
  }

  private errorCode(error: unknown): string {
    let current: unknown = error;
    for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
      if ('status' in current && typeof current.status === 'number') return `HTTP_${current.status}`;
      if ('code' in current && typeof current.code === 'string'
        && /^[A-Z][A-Z0-9_]{1,47}$/.test(current.code)) return current.code;
      if (current instanceof Error && /^[A-Z0-9_]{1,48}$/.test(current.message)) return current.message;
      current = 'cause' in current ? current.cause : undefined;
    }
    return 'DELIVERY_FAILED';
  }

  private positiveInteger(value: string | undefined, fallback: number, max: number): number {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
  }
}
