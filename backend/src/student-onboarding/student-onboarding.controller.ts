import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { StudentOnboardingService } from './student-onboarding.service.js';

type RequestWithUser = Request & { user?: { id: string; role: string } };

@Controller('api/v1')
export class StudentOnboardingController {
  constructor(private readonly onboarding: StudentOnboardingService) {}

  @Post('student-registrations')
  @HttpCode(202)
  requestRegistration(@Body() body: unknown) {
    const input = body as Record<string, unknown> | null;
    return this.onboarding.requestRegistration(input?.email);
  }

  @Get('student-registrations/:token')
  getRegistration(@Param('token') token: string) {
    return this.onboarding.getRegistration(token);
  }

  @Post('student-registrations/complete')
  @HttpCode(201)
  completeRegistration(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.onboarding.completeRegistration(body, response);
  }

  @Get('programs')
  getPrograms() {
    return this.onboarding.getPrograms();
  }

  @Post('admin/programs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  createProgram(@Req() request: RequestWithUser, @Body() body: unknown) {
    return this.onboarding.createProgram(request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' }, body);
  }

  @Post('admin/allowlist/imports')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  @HttpCode(202)
  startAllowlistImport(
    @Req() request: RequestWithUser,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.onboarding.startAllowlistImport(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      body,
      idempotencyKey,
    );
  }

  // PRD v4 route aliases; keep the earlier allowlist URLs working for existing collections.
  @Post('admin/student-email-imports')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  @HttpCode(202)
  startStudentEmailImport(
    @Req() request: RequestWithUser,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.onboarding.startAllowlistImport(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      body,
      idempotencyKey,
    );
  }

  @Get('admin/allowlist/imports/:importId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  getAllowlistImport(@Req() request: RequestWithUser, @Param('importId') importId: string) {
    return this.onboarding.getAllowlistImport(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      importId,
    );
  }

  @Get('admin/student-email-imports/:importId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  getStudentEmailImport(@Req() request: RequestWithUser, @Param('importId') importId: string) {
    return this.onboarding.getAllowlistImport(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      importId,
    );
  }

  @Get('admin/allowlist')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  listAllowlist(@Req() request: RequestWithUser, @Query() query: Record<string, unknown>) {
    return this.onboarding.listAllowlist(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      query,
    );
  }

  @Get('admin/student-allowlist')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  listStudentAllowlist(@Req() request: RequestWithUser, @Query() query: Record<string, unknown>) {
    return this.onboarding.listAllowlist(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      query,
    );
  }

  @Post('admin/allowlist/:entryId/revoke')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  revokeAllowlistEntry(
    @Req() request: RequestWithUser,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
  ) {
    return this.onboarding.revokeAllowlistEntry(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      entryId,
      body,
    );
  }

  @Post('admin/student-allowlist/:entryId/revocation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  revokeStudentAllowlistEntry(
    @Req() request: RequestWithUser,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
  ) {
    return this.onboarding.revokeAllowlistEntry(
      request.user as { id: string; role: 'PORTAL_HR' | 'MASTER_ADMIN' },
      entryId,
      body,
    );
  }
}
