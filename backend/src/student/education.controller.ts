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
import { EducationService } from './education.service.js';

type AuthenticatedRequest = Request & {
  user?: { id: string; role: string };
};

@Controller('api/v1/students/me/educations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class EducationController {
  constructor(private readonly educationService: EducationService) {}

  @Get()
  getEducations(
    @Req() request: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.educationService.getEducations(
      request.user!.id,
      limit,
      cursor,
    );
  }

  @Post()
  addEducation(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    return this.educationService.addEducation(request.user!.id, body);
  }

  @Patch(':educationId')
  updateEducation(
    @Req() request: AuthenticatedRequest,
    @Param('educationId') educationId: string,
    @Body() body: unknown,
  ) {
    return this.educationService.updateEducation(
      request.user!.id,
      educationId,
      body,
    );
  }

  @Delete(':educationId')
  @HttpCode(204)
  deleteEducation(
    @Req() request: AuthenticatedRequest,
    @Param('educationId') educationId: string,
  ) {
    return this.educationService.deleteEducation(
      request.user!.id,
      educationId,
    );
  }
}
