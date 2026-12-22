import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ApplicationsService, type ApplicationActor } from './applications.service.js';

type AuthRequest = Request & { user?: ApplicationActor };
@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Post('jobs/:jobId/applications')
  @Roles('STUDENT')
  @HttpCode(201)
  async apply(@Req() req: AuthRequest, @Param('jobId') jobId: string, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.apply(req.user!, jobId, key, body);
    res.setHeader('ETag', result.etag);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return { data: result.data };
  }

  @Get('students/me/applications')
  @Roles('STUDENT')
  listMine(@Req() req: AuthRequest, @Query() query: Record<string, unknown>) { return this.applications.listMine(req.user!, query); }

  @Get('applications/:applicationId')
  @Roles('STUDENT')
  async getMine(@Req() req: AuthRequest, @Param('applicationId') id: string, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.getMine(req.user!, id); res.setHeader('ETag', result.etag); return {data:result.data};
  }

  @Post('applications/:applicationId/withdrawal')
  @Roles('STUDENT')
  @HttpCode(200)
  async withdraw(@Req() req: AuthRequest, @Param('applicationId') id: string, @Headers('if-match') etag: string | undefined, @Body() body: unknown, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.withdraw(req.user!, id, etag, body); res.setHeader('ETag', result.etag); return {data:result.data};
  }

  @Get('companies/:companyId/jobs/:jobId/applications')
  @Roles('COMPANY_USER')
  listForJob(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('jobId') jobId: string, @Query() query: Record<string, unknown>) { return this.applications.listForJob(req.user!, companyId, jobId, query); }

  @Get('companies/:companyId/applications/:applicationId')
  @Roles('COMPANY_USER')
  async getForCompany(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.getForCompany(req.user!, companyId, id); res.setHeader('ETag',result.etag); return {data:result.data};
  }

  @Post('companies/:companyId/applications/:applicationId/stage-transitions')
  @Roles('COMPANY_USER')
  @HttpCode(200)
  async transition(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string, @Headers('if-match') etag: string | undefined, @Body() body: unknown, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.transition(req.user!, companyId, id, etag, body); res.setHeader('ETag',result.etag); return {data:result.data};
  }

  @Get('companies/:companyId/applications/:applicationId/interview')
  @Roles('COMPANY_USER')
  async getInterview(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.getInterview(req.user!, companyId, id);
    res.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Put('companies/:companyId/applications/:applicationId/interview')
  @Roles('COMPANY_USER')
  async saveInterview(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string, @Headers('if-match') etag: string | undefined, @Body() body: unknown, @Res({passthrough:true}) res: Response) {
    const result = await this.applications.saveInterview(req.user!, companyId, id, etag, body);
    res.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Get('students/me/interviews')
  @Roles('STUDENT')
  listInterviews(@Req() req: AuthRequest) {
    return this.applications.listStudentInterviews(req.user!);
  }

  @Get('companies/:companyId/applications/:applicationId/offer')
  @Roles('COMPANY_USER')
  getCompanyOffer(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string) {
    return this.applications.getOffer(req.user!, id, companyId);
  }

  @Post('companies/:companyId/applications/:applicationId/offer')
  @Roles('COMPANY_USER')
  sendOffer(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string, @Headers('if-match') etag: string | undefined, @Body() body: unknown) {
    return this.applications.sendOffer(req.user!, companyId, id, etag, body);
  }

  @Get('applications/:applicationId/offer')
  @Roles('STUDENT')
  getStudentOffer(@Req() req: AuthRequest, @Param('applicationId') id: string) {
    return this.applications.getOffer(req.user!, id);
  }

  @Post('applications/:applicationId/offer/response')
  @Roles('STUDENT')
  @HttpCode(200)
  respondToOffer(@Req() req: AuthRequest, @Param('applicationId') id: string, @Headers('if-match') etag: string | undefined, @Body() body: unknown) {
    return this.applications.respondToOffer(req.user!, id, etag, body);
  }

  @Get('companies/:companyId/applications/:applicationId/notes')
  @Roles('COMPANY_USER')
  listNotes(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string) { return this.applications.listNotes(req.user!, companyId, id); }

  @Post('companies/:companyId/applications/:applicationId/notes')
  @Roles('COMPANY_USER')
  @HttpCode(201)
  addNote(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Param('applicationId') id: string, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown) { return this.applications.addNote(req.user!, companyId, id, key, body); }

  @Get('students/me/saved-jobs')
  @Roles('STUDENT')
  listSaved(@Req() req: AuthRequest) { return this.applications.listSaved(req.user!); }

  @Put('students/me/saved-jobs/:jobId')
  @Roles('STUDENT')
  save(@Req() req: AuthRequest, @Param('jobId') jobId: string) { return this.applications.save(req.user!, jobId); }

  @Delete('students/me/saved-jobs/:jobId')
  @Roles('STUDENT')
  @HttpCode(204)
  unsave(@Req() req: AuthRequest, @Param('jobId') jobId: string) { return this.applications.unsave(req.user!, jobId); }
}
