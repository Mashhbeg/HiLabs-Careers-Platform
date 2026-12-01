import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { EmailOutboxService } from '../email/email-outbox.service.js';
import { DatabaseService } from '../database/database.service.js';
import { DevMailboxService } from '../student-onboarding/dev-mailbox.service.js';

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DatabaseService, useValue: { query: vi.fn(), connect: vi.fn() } },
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
});
