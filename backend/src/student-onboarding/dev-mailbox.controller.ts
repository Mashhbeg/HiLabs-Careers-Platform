import { Controller, Get, Query } from '@nestjs/common';
import { DevMailboxService } from './dev-mailbox.service.js';

@Controller('dev')
export class DevMailboxController {
  constructor(private readonly mailbox: DevMailboxService) {}

  @Get('mailbox')
  getLatestRegistration(
    @Query('email') email?: string,
    @Query('to') to?: string,
    @Query('template') template?: string,
  ) {
    if (to !== undefined || template !== undefined) return this.mailbox.getMessage(to, template);
    return this.mailbox.getLatestRegistration(email);
  }
}
