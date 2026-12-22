import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { EmailOutboxService } from '../email/email-outbox.service.js';
import { DatabaseService } from '../database/database.service.js';
import { DevMailboxService } from '../student-onboarding/dev-mailbox.service.js';

describe('AuthService', () => {
  let service: AuthService;
  const database = { query: vi.fn(), connect: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DatabaseService, useValue: database },
        { provide: DevMailboxService, useValue: { getLatest: vi.fn() } },
        {
          provide: JwtService,
          useValue: {
            signAsync: vi.fn(),
            verifyAsync: vi.fn(),
          },
        },
        { provide: EmailOutboxService, useValue: { enqueue: vi.fn() } },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('rejects a refresh cookie for a different account before rotating it', async () => {
    database.query.mockResolvedValueOnce({ rows: [{ user_id: 'company-user' }] });
    await expect(service.refresh('refresh-cookie', {}, 'student-user')).rejects.toThrow(
      'This refresh session belongs to a different account',
    );
    expect(database.query).toHaveBeenCalledTimes(1);
    expect(database.connect).not.toHaveBeenCalled();
  });
});
