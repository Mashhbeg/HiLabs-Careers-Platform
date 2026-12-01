import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { EmailMessage, EmailProvider } from './email-provider.js';

@Injectable()
export class ResendEmailProvider implements EmailProvider {
  async send(message: EmailMessage): Promise<string | void> {
    // In local development, send all flow emails to one configured Gmail inbox.
    // The original synthetic recipients and tokens remain available through the
    // development mailbox endpoints, so the Postman flow can still fetch links.
    const devMailboxEnabled =
      process.env.NODE_ENV !== 'production' && process.env.DEV_MAILBOX === 'true';
    const testRecipient = process.env.RESEND_TEST_RECIPIENT?.trim().toLowerCase();
    const hasGmailSink = Boolean(testRecipient && /^[a-z0-9._%+-]+@gmail\.com$/i.test(testRecipient));
    const postmanEmailTestMode =
      process.env.NODE_ENV === 'production' && process.env.POSTMAN_EMAIL_TEST_MODE === 'true';

    if (devMailboxEnabled && !hasGmailSink) {
      console.info(`[development email] to=${message.to} subject=${message.subject}\n${message.text}`);
      return;
    }

    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.RESEND_FROM_EMAIL?.trim();
    // In the opt-in hosted Postman test mode, route synthetic .test mailboxes
    // to the configured Gmail sink. Real Gmail recipients continue to receive
    // their own messages directly.
    const isSyntheticTestAddress = /@(?:[a-z0-9-]+\.)*example\.test$/i.test(message.to);
    const useGmailSink = devMailboxEnabled || (postmanEmailTestMode && isSyntheticTestAddress);
    if (postmanEmailTestMode && isSyntheticTestAddress && !hasGmailSink) {
      throw new ServiceUnavailableException('Postman email test mode requires a Gmail RESEND_TEST_RECIPIENT');
    }
    const deliveryRecipient = useGmailSink && hasGmailSink ? testRecipient! : message.to;

    if (!apiKey || !from) {
      throw new ServiceUnavailableException('Email delivery is not configured');
    }

    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          from,
          to: [deliveryRecipient],
          subject: message.subject,
          text: message.text,
          html: message.html ?? this.toHtml(message.text),
        }),
      });
    } catch {
      throw new ServiceUnavailableException('Email provider is unavailable');
    }

    if (!response.ok) {
      // Do not include provider response bodies, which may contain recipient or account details.
      console.error(`Resend rejected an email with HTTP ${response.status}`);
      throw new ServiceUnavailableException('Email provider rejected the message');
    }
    try {
      const result = await response.json() as { id?: unknown };
      return typeof result.id === 'string' ? result.id : undefined;
    } catch {
      return undefined;
    }
  }

  private toHtml(text: string): string {
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    return `<p>${escaped.replace(/\r?\n/g, '<br>')}</p>`;
  }
}
