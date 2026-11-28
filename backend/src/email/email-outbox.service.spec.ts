import { describe, expect, it, vi } from 'vitest';
import { EmailOutboxService } from './email-outbox.service.js';

describe('EmailOutboxService', () => {
  it('queues the message payload in the database', async () => {
    const database = {
      query: vi.fn().mockResolvedValue({ rows: [{ id: 'mail-1' }] }),
    };
    const service = new EmailOutboxService(database as never, { send: vi.fn() });

    const id = await service.enqueue({ to: 'student@example.test', subject: 'Verify', text: 'Link' });

    expect(id).toBe('mail-1');
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.email_outbox'),
      ['student@example.test', 'Verify', JSON.stringify({ text: 'Link', html: undefined }), 'NOTIFICATION'],
    );
  });

  it('marks delivered emails as sent and clears token-bearing content', async () => {
    const database = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    const provider = { send: vi.fn().mockResolvedValue('resend-message-id') };
    const service = new EmailOutboxService(database as never, provider);
    const deliver = (service as unknown as { deliver: (item: unknown) => Promise<void> }).deliver.bind(service);

    await deliver({
      id: 'mail-1', recipient: 'student@example.test', subject: 'Verify',
      payload: { text: 'one-time token link' }, attempts: 1, max_attempts: 8, category: 'SECURITY',
    });

    expect(provider.send).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'mail-1' }));
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'SENT', payload = '{}'::jsonb"),
      ['mail-1', 'resend-message-id'],
    );
  });

  it('schedules a retry on a temporary delivery failure', async () => {
    const database = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    const provider = { send: vi.fn().mockRejectedValue(new Error('DELIVERY_FAILED')) };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new EmailOutboxService(database as never, provider);
    const deliver = (service as unknown as { deliver: (item: unknown) => Promise<void> }).deliver.bind(service);

    await deliver({
      id: 'mail-1', recipient: 'student@example.test', subject: 'Verify',
      payload: { text: 'one-time token link' }, attempts: 1, max_attempts: 8, category: 'SECURITY',
    });

    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining("status = $2"),
      ['mail-1', 'PENDING', 15, 'DELIVERY_FAILED'],
    );
    vi.restoreAllMocks();
  });

  it('defers non-security email until the next UTC day near the daily cap', async () => {
    vi.stubEnv('RESEND_DAILY_EMAIL_LIMIT', '100');
    vi.stubEnv('RESEND_SECURITY_RESERVE', '10');
    const database = {
      query: vi.fn()
        .mockResolvedValueOnce({ rows: [{ sent_today: '90' }] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    const provider = { send: vi.fn() };
    const service = new EmailOutboxService(database as never, provider);
    const deliver = (service as unknown as { deliver: (item: unknown) => Promise<void> }).deliver.bind(service);

    await deliver({
      id: 'mail-2', recipient: 'student@example.test', subject: 'Update',
      payload: { text: 'Non-security update' }, attempts: 1, max_attempts: 8, category: 'NOTIFICATION',
    });

    expect(provider.send).not.toHaveBeenCalled();
    expect(database.query).toHaveBeenCalledTimes(2);
    expect(database.query.mock.calls[1][0]).toContain('AT TIME ZONE \'UTC\'');
    expect(database.query.mock.calls[1][1]).toEqual(['mail-2']);
    vi.unstubAllEnvs();
  });
});
