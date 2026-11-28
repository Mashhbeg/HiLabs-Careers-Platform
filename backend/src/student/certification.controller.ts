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
import { CertificationService } from './certification.service.js';

type AuthenticatedRequest = Request & { user?: { id: string; role: string } };

@Controller('api/v1/students/me/certifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class CertificationController {
  constructor(private readonly certificationService: CertificationService) {}

  @Get()
  getCertifications(
    @Req() request: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.certificationService.getCertifications(
      request.user!.id,
      limit,
      cursor,
    );
  }

  @Post()
  addCertification(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.certificationService.addCertification(request.user!.id, body);
  }

  @Patch(':certificationId')
  updateCertification(
    @Req() request: AuthenticatedRequest,
    @Param('certificationId') certificationId: string,
    @Body() body: unknown,
  ) {
    return this.certificationService.updateCertification(
      request.user!.id,
      certificationId,
      body,
    );
  }

  @Delete(':certificationId')
  @HttpCode(204)
  deleteCertification(
    @Req() request: AuthenticatedRequest,
    @Param('certificationId') certificationId: string,
  ) {
    return this.certificationService.deleteCertification(
      request.user!.id,
      certificationId,
    );
  }
}
