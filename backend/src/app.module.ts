import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { StudentModule } from './student/student.module.js';
import { SkillsModule } from './skills/skills.module.js';
import { FilesModule } from './files/files.module.js';
import { DatabaseModule } from './database/database.module.js';
import { StudentOnboardingModule } from './student-onboarding/student-onboarding.module.js';
import { CompanyOnboardingModule } from './company-onboarding/company-onboarding.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { ApplicationsModule } from './applications/applications.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { AppController } from './app.controller.js';
import { P1Module } from './p1/p1.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    DatabaseModule,
    AuthModule,
    StudentModule,
    SkillsModule,
    FilesModule,
    StudentOnboardingModule,
    CompanyOnboardingModule,
    JobsModule,
    ApplicationsModule,
    PlatformModule,
    P1Module,
  ],
  controllers: [AppController],
})
export class AppModule {}
