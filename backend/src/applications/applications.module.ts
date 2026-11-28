import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { StudentModule } from '../student/student.module.js';
import { ApplicationsController } from './applications.controller.js';
import { ApplicationsService } from './applications.service.js';

@Module({
  imports: [AuthModule, StudentModule],
  controllers: [ApplicationsController],
  providers: [ApplicationsService],
})
export class ApplicationsModule {}
