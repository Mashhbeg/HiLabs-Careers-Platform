import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ExperienceService } from './experience.service.js';

type AuthenticatedRequest = Request & {
  user?: { id: string; role: string };
};

@Controller('api/v1/students/me/experiences')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class ExperienceController {
  constructor(private readonly experienceService: ExperienceService) {}

  @Get()
  getExperiences(
    @Req() request: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.experienceService.getExperiences(
      request.user!.id,
      limit,
      cursor,
    );
  }

  @Post()
  addExperience(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    return this.experienceService.addExperience(request.user!.id, body);
  }

  @Patch(':experienceId')
  updateExperience(
    @Req() request: AuthenticatedRequest,
    @Param('experienceId') experienceId: string,
    @Body() body: unknown,
  ) {
    return this.experienceService.updateExperience(
      request.user!.id,
      experienceId,
      body,
    );
  }

  @Delete(':experienceId')
  @HttpCode(204)
  deleteExperience(
    @Req() request: AuthenticatedRequest,
    @Param('experienceId') experienceId: string,
  ) {
    return this.experienceService.deleteExperience(
      request.user!.id,
      experienceId,
    );
  }
}
