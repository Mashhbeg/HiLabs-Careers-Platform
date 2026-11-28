import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResendEmailProvider } from './resend-email.provider.js';

describe('ResendEmailProvider', () => {
  const provider = new ResendEmailProvider();

  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DEV_MAILBOX', 'false');
    vi.stubEnv('RESEND_API_KEY', 'test-resend-key');
    vi.stubEnv('RESEND_FROM_EMAIL', 'HiLabs Test <test@example.test>');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sends email through the Resend API using the configured sender', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);

    await provider.send({
      to: 'student@example.test',
      subject: 'Verify your email',
      text: 'Open this link: https://example.test/verify?token=abc',
      idempotencyKey: 'email-job-1',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith('https://api.resend.com/emails', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer test-resend-key', 'Idempotency-Key': 'email-job-1' }),
      body: expect.stringContaining('student@example.test'),
    }));
  });

  it('uses the development mailbox instead of Resend when credentials are absent', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_MAILBOX', 'true');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('RESEND_FROM_EMAIL', '');
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await provider.send({ to: 'student@example.test', subject: 'Verify', text: 'Link' });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[development email]'));
  });

  it('fails clearly when delivery is not configured outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('RESEND_FROM_EMAIL', '');

    await expect(provider.send({ to: 'student@example.test', subject: 'Verify', text: 'Link' }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('reports Resend rejection without exposing its response body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 422 }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(provider.send({ to: 'student@example.test', subject: 'Verify', text: 'Link' }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(errorLog).toHaveBeenCalledWith('Resend rejected an email with HTTP 422');
  });
});
