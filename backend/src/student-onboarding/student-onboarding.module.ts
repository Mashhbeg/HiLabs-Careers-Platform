import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { FilesModule } from '../files/files.module.js';
import { StudentOnboardingController } from './student-onboarding.controller.js';
import { StudentOnboardingService } from './student-onboarding.service.js';
import { DevMailboxController } from './dev-mailbox.controller.js';
import { EmailModule } from '../email/email.module.js';

@Module({
  imports: [
    AuthModule,
    DatabaseModule,
    FilesModule,
    EmailModule,
  ],
  controllers: [StudentOnboardingController, DevMailboxController],
  providers: [StudentOnboardingService],
})
export class StudentOnboardingModule {}
