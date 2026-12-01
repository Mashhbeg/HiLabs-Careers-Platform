import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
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
import { JobsService, type Actor } from './jobs.service.js';

type AuthenticatedRequest = Request & { user?: Actor };

@Controller('api/v1')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Post('companies/:companyId/jobs/:jobId/copies')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  @HttpCode(201)
  async copyJob(@Req() request: AuthenticatedRequest, @Param('companyId') companyId: string, @Param('jobId') jobId: string, @Res({passthrough:true}) response: Response) {
    const result=await this.jobs.copyJob(request.user!,companyId,jobId); response.setHeader('ETag',result.etag); return {data:result.data};
  }

  @Post('companies/:companyId/jobs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  @HttpCode(201)
  async createJob(
    @Req() request: AuthenticatedRequest,
    @Param('companyId') companyId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.jobs.createJob(request.user!, companyId, body, key);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Get('companies/:companyId/jobs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  listCompanyJobs(
    @Req() request: AuthenticatedRequest,
    @Param('companyId') companyId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.jobs.listCompanyJobs(request.user!, companyId, query);
  }

  @Get('companies/:companyId/jobs/:jobId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  async getCompanyJob(
    @Req() request: AuthenticatedRequest,
    @Param('companyId') companyId: string,
    @Param('jobId') jobId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.jobs.getCompanyJob(request.user!, companyId, jobId);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Patch('companies/:companyId/jobs/:jobId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  async updateJob(
    @Req() request: AuthenticatedRequest,
    @Param('companyId') companyId: string,
    @Param('jobId') jobId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.jobs.updateJob(request.user!, companyId, jobId, body, ifMatch);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Post('companies/:companyId/jobs/:jobId/publication')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  @HttpCode(201)
  async publishJob(
    @Req() request: AuthenticatedRequest,
    @Param('companyId') companyId: string,
    @Param('jobId') jobId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.jobs.publishJob(request.user!, companyId, jobId);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Post('companies/:companyId/jobs/:jobId/closure')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  @HttpCode(201)
  async closeJob(
    @Req() request: AuthenticatedRequest,
    @Param('companyId') companyId: string,
    @Param('jobId') jobId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.jobs.closeJob(request.user!, companyId, jobId);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Get('jobs')
  @UseGuards(JwtAuthGuard)
  listJobs(@Req() request: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.jobs.listJobs(request.user!, query);
  }

  @Get('jobs/:jobId')
  @UseGuards(JwtAuthGuard)
  async getJob(
    @Req() request: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.jobs.getJob(request.user!, jobId);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }
}
