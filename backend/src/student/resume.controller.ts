import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ResumeService } from './resume.service.js';

type AuthenticatedRequest = Request & { user?: { id: string; role: string } };

@Controller('api/v1/students/me/resumes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class ResumeController {
  constructor(private readonly resumeService: ResumeService) {}

  @Get(':resumeId/parsed')
  getParsedResume(@Req() request: AuthenticatedRequest, @Param('resumeId') resumeId: string) {
    return this.resumeService.getParsedResume(request.user!.id, resumeId);
  }

  @Get()
  getResumes(
    @Req() request: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.resumeService.getResumes(request.user!.id, limit, cursor);
  }

  @Post()
  async addResume(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.resumeService.addResume(
      request.user!.id,
      body,
      idempotencyKey,
    );
    if (result.replayed) response.setHeader('Idempotent-Replayed', 'true');
    return result.response;
  }

  @Put(':resumeId/current')
  setCurrentResume(
    @Req() request: AuthenticatedRequest,
    @Param('resumeId') resumeId: string,
  ) {
    return this.resumeService.setCurrentResume(request.user!.id, resumeId);
  }

  @Delete(':resumeId')
  @HttpCode(204)
  deleteResume(
    @Req() request: AuthenticatedRequest,
    @Param('resumeId') resumeId: string,
  ) {
    return this.resumeService.deleteResume(request.user!.id, resumeId);
  }
}
