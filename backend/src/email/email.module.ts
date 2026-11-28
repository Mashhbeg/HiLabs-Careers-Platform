import { Module } from '@nestjs/common';
import { EMAIL_PROVIDER } from './email-provider.js';
import { ResendEmailProvider } from './resend-email.provider.js';
import { DatabaseModule } from '../database/database.module.js';
import { EmailOutboxService } from './email-outbox.service.js';
import { DevMailboxService } from '../student-onboarding/dev-mailbox.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [
    ResendEmailProvider,
    { provide: EMAIL_PROVIDER, useExisting: ResendEmailProvider },
    EmailOutboxService,
    DevMailboxService,
  ],
  exports: [EMAIL_PROVIDER, EmailOutboxService, DevMailboxService],
})
export class EmailModule {}
