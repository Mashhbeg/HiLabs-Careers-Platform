import { NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DevMailboxService } from './dev-mailbox.service.js';

describe('DevMailboxService', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalMailboxFlag = process.env.DEV_MAILBOX;
  let service: DevMailboxService;

  beforeEach(() => {
    service = new DevMailboxService();
    process.env.NODE_ENV = 'development';
    process.env.DEV_MAILBOX = 'true';
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalMailboxFlag === undefined) delete process.env.DEV_MAILBOX;
    else process.env.DEV_MAILBOX = originalMailboxFlag;
  });

  it('returns the latest registration token for a normalized email', () => {
    service.recordRegistration('Student@example.test', 'token-value', 'http://localhost/link/token-value');

    expect(service.getLatestRegistration(' student@example.test ')).toMatchObject({
      data: {
        email: 'student@example.test',
        token: 'token-value',
        link: 'http://localhost/link/token-value',
      },
    });
  });

  it('does not expose mailbox contents unless explicitly enabled outside production', () => {
    service.recordRegistration('student@example.test', 'token-value', 'http://localhost/link/token-value');
    process.env.NODE_ENV = 'production';

    expect(() => service.getLatestRegistration('student@example.test')).toThrow(NotFoundException);
  });

  it('returns not found when no message exists for the address', () => {
    expect(() => service.getLatestRegistration('student@example.test')).toThrow(NotFoundException);
  });
});
