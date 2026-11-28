import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { P1Service, type P1Actor } from './p1.service.js';

type AuthRequest = Request & { user?: P1Actor };

@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class P1Controller {
  constructor(private readonly p1: P1Service) {}

  @Get('auth/sessions') sessions(@Req() r: AuthRequest) {
    const cookieName = process.env.NODE_ENV === 'production' ? '__Host-refresh' : 'refresh_token';
    return this.p1.sessions(r.user!, r.cookies?.[cookieName]);
  }
  @Delete('auth/sessions/:sessionId') @HttpCode(204) revokeSession(@Req() r: AuthRequest, @Param('sessionId') id: string) { return this.p1.revokeSession(r.user!, id); }

  @Post('admin/student-allowlist') @Roles('PORTAL_HR','MASTER_ADMIN') @HttpCode(201)
  addAllowlist(@Req() r: AuthRequest, @Body() b: unknown) { return this.p1.addAllowlist(r.user!, b); }
  @Post('admin/students/:userId/deactivation') @Roles('PORTAL_HR','MASTER_ADMIN')
  deactivateStudent(@Req() r: AuthRequest, @Param('userId') id: string, @Body() b: unknown) { return this.p1.setStudentActive(r.user!, id, false, b); }
  @Post('admin/students/:userId/reactivation') @Roles('PORTAL_HR','MASTER_ADMIN')
  reactivateStudent(@Req() r: AuthRequest, @Param('userId') id: string, @Body() b: unknown) { return this.p1.setStudentActive(r.user!, id, true, b); }
  @Patch('admin/programs/:programId') @Roles('PORTAL_HR','MASTER_ADMIN')
  patchProgram(@Req() r: AuthRequest, @Param('programId') id: string, @Body() b: unknown) { return this.p1.patchProgram(r.user!, id, b); }
  @Patch('admin/students/:userId/enrollment') @Roles('PORTAL_HR','MASTER_ADMIN')
  patchEnrollment(@Req() r: AuthRequest, @Param('userId') id: string, @Body() b: unknown) { return this.p1.patchEnrollment(r.user!, id, b); }

  @Post('admin/company-registration-invitations/:invitationId/extension') @Roles('PORTAL_HR','MASTER_ADMIN')
  extendCompanyInvite(@Req() r: AuthRequest, @Param('invitationId') id: string, @Body() b: unknown) { return this.p1.extendCompanyInvite(r.user!, id, b); }
  @Patch('companies/:companyId/members/:userId') @Roles('COMPANY_USER')
  patchCompanyMember(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('userId') u: string, @Body() b: unknown) { return this.p1.patchCompanyMember(r.user!, c, u, b); }
  @Post('companies/:companyId/hr-invitations/:invitationId/resend') @Roles('COMPANY_USER')
  resendHrInvite(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('invitationId') i: string) { return this.p1.resendHrInvite(r.user!, c, i); }
  @Post('companies/:companyId/domains') @Roles('COMPANY_USER') @HttpCode(201)
  addCompanyDomain(@Req() r: AuthRequest, @Param('companyId') c: string, @Body() b: unknown) { return this.p1.addCompanyDomain(r.user!, c, b); }
  @Delete('companies/:companyId/domains/:domainId') @Roles('COMPANY_USER') @HttpCode(200)
  deleteCompanyDomain(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('domainId') d: string) { return this.p1.deleteCompanyDomain(r.user!, c, d); }

  @Delete('companies/:companyId/jobs/:jobId') @Roles('COMPANY_USER') @HttpCode(200)
  deleteDraftJob(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('jobId') j: string) { return this.p1.deleteDraftJob(r.user!, c, j); }
  @Patch('companies/:companyId/applications/:applicationId/notes/:noteId') @Roles('COMPANY_USER')
  patchNote(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('applicationId') a: string, @Param('noteId') n: string, @Body() b: unknown) { return this.p1.patchNote(r.user!, c, a, n, b); }
  @Delete('companies/:companyId/applications/:applicationId/notes/:noteId') @Roles('COMPANY_USER') @HttpCode(204)
  deleteNote(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('applicationId') a: string, @Param('noteId') n: string) { return this.p1.deleteNote(r.user!, c, a, n); }
  @Post('companies/:companyId/applications/stage-transitions/bulk') @Roles('COMPANY_USER') @HttpCode(200)
  bulkTransition(@Req() r: AuthRequest, @Param('companyId') c: string, @Body() b: unknown) { return this.p1.bulkTransition(r.user!, c, b); }
  @Post('companies/:companyId/talent/:studentId/job-invitations') @Roles('COMPANY_USER') @HttpCode(201)
  inviteToJob(@Req() r: AuthRequest, @Param('companyId') c: string, @Param('studentId') s: string, @Body() b: unknown) { return this.p1.inviteToJob(r.user!, c, s, b); }

  @Post('notifications/read-all') @HttpCode(200) readAll(@Req() r: AuthRequest) { return this.p1.readAll(r.user!); }
  @Get('notifications/preferences') async getNotificationPreferences(@Req() r: AuthRequest, @Res({passthrough:true}) res: Response) { const o=await this.p1.getNotificationPreferences(r.user!);res.setHeader('ETag',o.etag);return {data:o.data}; }
  @Put('notifications/preferences') async putNotificationPreferences(@Req() r: AuthRequest, @Body() b: unknown, @Headers('if-match') tag: string|undefined, @Res({passthrough:true}) res: Response) { const o=await this.p1.putNotificationPreferences(r.user!,b,tag);res.setHeader('ETag',o.etag);return {data:o.data}; }
}
