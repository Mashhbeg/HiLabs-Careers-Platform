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

  it('forwards all development flow messages to the configured Gmail inbox', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_MAILBOX', 'true');
    vi.stubEnv('RESEND_TEST_RECIPIENT', 'verified@gmail.com');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    log.mockClear();
    await provider.send({ to: 'verified+hicap-a1b2c3d4e5f6@gmail.com', subject: 'Verify your email', text: 'Open your verification link.' });
    await provider.send({ to: 'company.hr.run@example.test', subject: 'Company invitation', text: 'Open your invitation link.' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const recipients = fetchMock.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)).to);
    expect(recipients).toEqual([['verified@gmail.com'], ['verified@gmail.com']]);
    expect(log).not.toHaveBeenCalled();
  });

  it('keeps development messages local when no Gmail sink is configured', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_MAILBOX', 'true');
    vi.stubEnv('RESEND_TEST_RECIPIENT', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await provider.send({ to: 'company.hr.run@example.test', subject: 'Invite', text: 'Link' });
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
