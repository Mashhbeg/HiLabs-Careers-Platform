import { Module } from '@nestjs/common';
import {
  StudentController,
  StudentProfileController,
} from './student.controller.js';
import { EducationController } from './education.controller.js';
import { ExperienceController } from './experience.controller.js';
import { ProjectController } from './project.controller.js';
import { CertificationController } from './certification.controller.js';
import { ResumeController } from './resume.controller.js';
import { ProfileCompletionController } from './profile-completion.controller.js';

import { StudentService } from './student.service.js';
import { EducationService } from './education.service.js';
import { ExperienceService } from './experience.service.js';
import { ProjectService } from './project.service.js';
import { CertificationService } from './certification.service.js';
import { ResumeService } from './resume.service.js';
import { ProfileCompletionService } from './profile-completion.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [
    StudentController,
    StudentProfileController,
    EducationController,
    ExperienceController,
    ProjectController,
    CertificationController,
    ResumeController,
    ProfileCompletionController,
  ],
  providers: [
    StudentService,
    EducationService,
    ExperienceService,
    ProjectService,
    CertificationService,
    ResumeService,
    ProfileCompletionService,
  ],
  exports: [ProfileCompletionService],
})
export class StudentModule {}
