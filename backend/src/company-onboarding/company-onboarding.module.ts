import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CompanyOnboardingController } from './company-onboarding.controller.js';
import { CompanyOnboardingService } from './company-onboarding.service.js';
import { StudentOnboardingModule } from '../student-onboarding/student-onboarding.module.js';
import { EmailModule } from '../email/email.module.js';

@Module({
  imports: [AuthModule, StudentOnboardingModule, EmailModule],
  controllers: [CompanyOnboardingController],
  providers: [CompanyOnboardingService],
})
export class CompanyOnboardingModule {}
