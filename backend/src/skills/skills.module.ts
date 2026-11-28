import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import {
  AdminSkillsController,
  SkillsCatalogController,
  StudentSkillsController,
} from './skills.controller.js';
import { SkillsService } from './skills.service.js';

@Module({
  imports: [
    AuthModule,
  ],
  controllers: [
    SkillsCatalogController,
    StudentSkillsController,
    AdminSkillsController,
  ],
  providers: [SkillsService],
})
export class SkillsModule {}
