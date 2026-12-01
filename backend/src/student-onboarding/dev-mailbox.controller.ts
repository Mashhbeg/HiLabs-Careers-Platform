import { Controller, Get, Headers, NotFoundException, Query } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { DevMailboxService } from './dev-mailbox.service.js';

@Controller('dev')
export class DevMailboxController {
  constructor(private readonly mailbox: DevMailboxService) {}

  @Get('mailbox')
  getLatestRegistration(
    @Query('email') email?: string,
    @Query('to') to?: string,
    @Query('template') template?: string,
    @Headers('x-postman-mailbox-key') mailboxKey?: string,
  ) {
    this.assertMailboxAccess(mailboxKey);
    if (to !== undefined || template !== undefined) return this.mailbox.getMessage(to, template);
    return this.mailbox.getLatestRegistration(email);
  }

  private assertMailboxAccess(providedKey?: string) {
    if (process.env.NODE_ENV !== 'production') return;
    const expectedKey = process.env.POSTMAN_MAILBOX_API_KEY;
    const expectedBytes = Buffer.from(expectedKey ?? '', 'utf8');
    const providedBytes = Buffer.from(providedKey ?? '', 'utf8');
    if (
      process.env.POSTMAN_MAILBOX_ENABLED !== 'true'
      || !expectedKey
      || !providedKey
      || expectedKey.length < 32
      || providedBytes.length !== expectedBytes.length
      || !timingSafeEqual(providedBytes, expectedBytes)
    ) {
      // Keep disabled and unauthorized test mailbox requests indistinguishable.
      throw new NotFoundException();
    }
  }
}
