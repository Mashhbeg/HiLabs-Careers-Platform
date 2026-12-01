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
  UseGuards,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CompanyOnboardingService } from './company-onboarding.service.js';

type CompanyStaffRequest = Request & { user?: { id: string; role: string } };

@Controller('api/v1')
export class CompanyOnboardingController {
  constructor(private readonly onboarding: CompanyOnboardingService) {}

  @Post('admin/company-registration-invitations')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  @HttpCode(201)
  createInvitation(@Req() req: CompanyStaffRequest, @Body() body: unknown) {
    return this.onboarding.createInvitation(req.user!, body);
  }

  @Get('admin/company-registration-invitations')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  listInvitations(@Req() req: CompanyStaffRequest, @Query() query: Record<string, unknown>) {
    return this.onboarding.listInvitations(req.user!, query);
  }

  @Post('admin/company-registration-invitations/:invitationId/revocation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  revokeInvitation(@Req() req: CompanyStaffRequest, @Param('invitationId') id: string, @Body() body: unknown) {
    return this.onboarding.revokeInvitation(req.user!, id, body);
  }

  @Get('company-registration-invitations/:token')
  getInvitation(@Param('token') token: string) {
    return this.onboarding.getInvitation(token);
  }

  @Post('company-registrations')
  @HttpCode(201)
  registerCompany(@Body() body: unknown) {
    return this.onboarding.registerCompany(body);
  }

  @Post('admin/companies')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  @HttpCode(201)
  createCompany(@Req() req: CompanyStaffRequest, @Body() body: unknown) {
    return this.onboarding.createCompany(req.user!, body);
  }

  @Get('admin/companies')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  listCompanies(@Req() req: CompanyStaffRequest, @Query() query: Record<string, unknown>) {
    return this.onboarding.listCompanies(req.user!, query);
  }

  @Get('admin/companies/:companyId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  async getCompany(@Req() req: CompanyStaffRequest, @Param('companyId') id: string, @Res({passthrough:true}) res: Response) {
    const result=await this.onboarding.getCompany(req.user!, id); res.setHeader('ETag',result.etag); return {data:result.data};
  }

  @Patch('admin/companies/:companyId/permissions')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  updateCompanyPermissions(@Req() req: CompanyStaffRequest, @Param('companyId') id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.onboarding.updateCompanyPermissions(req.user!, id, body, ifMatch);
  }

  @Post('admin/companies/:companyId/domains/:domainId/verification')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  verifyCompanyDomain(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string, @Param('domainId') domainId: string, @Body() body: unknown) {
    return this.onboarding.verifyCompanyDomain(req.user!, companyId, domainId, body);
  }

  @Post('admin/companies/:companyId/verification-decision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  verificationDecision(@Req() req: CompanyStaffRequest, @Param('companyId') id: string, @Body() body: unknown) {
    return this.onboarding.verificationDecision(req.user!, id, body);
  }

  @Post('admin/companies/:companyId/suspension')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  suspend(@Req() req: CompanyStaffRequest, @Param('companyId') id: string, @Body() body: unknown) {
    return this.onboarding.changeCompanyState(req.user!, id, body, 'SUSPENDED');
  }

  @Post('admin/companies/:companyId/reactivation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  reactivate(@Req() req: CompanyStaffRequest, @Param('companyId') id: string, @Body() body: unknown) {
    return this.onboarding.changeCompanyState(req.user!, id, body, 'ACTIVE');
  }

  @Get('companies/:companyId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  getCompanyProfile(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string) {
    return this.onboarding.getCompanyProfile(req.user!, companyId);
  }

  @Patch('companies/:companyId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  patchCompanyProfile(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string, @Body() body: unknown) {
    return this.onboarding.patchCompanyProfile(req.user!, companyId, body);
  }

  @Get('companies/:companyId/hr-invitations')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  listHrInvitations(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string) {
    return this.onboarding.listHrInvitations(req.user!, companyId);
  }

  @Post('companies/:companyId/hr-invitations')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  @HttpCode(201)
  createHrInvitation(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string, @Body() body: unknown) {
    return this.onboarding.createHrInvitation(req.user!, companyId, body);
  }

  @Post('companies/:companyId/hr-invitations/:invitationId/revocation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  revokeHrInvitation(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string, @Param('invitationId') invitationId: string, @Body() body: unknown) {
    return this.onboarding.revokeHrInvitation(req.user!, companyId, invitationId, body);
  }

  @Get('hr-invitations/:token')
  getHrInvitation(@Param('token') token: string) {
    return this.onboarding.getHrInvitation(token);
  }

  @Post('hr-invitations/:token/accept')
  @HttpCode(201)
  acceptHrInvitation(@Param('token') token: string, @Body() body: unknown) {
    return this.onboarding.acceptHrInvitation(token, body);
  }

  @Get('companies/:companyId/membership-requests')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  listMembershipRequests(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string) {
    return this.onboarding.listMembershipRequests(req.user!, companyId);
  }

  @Post('companies/:companyId/membership-requests/:requestId/decision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  decideMembershipRequest(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string, @Param('requestId') requestId: string, @Body() body: unknown) {
    return this.onboarding.decideMembershipRequest(req.user!, companyId, requestId, body);
  }

  @Get('companies/:companyId/members')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  listMembers(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string) {
    return this.onboarding.listMembers(req.user!, companyId);
  }

  @Post('companies/:companyId/members/:userId/deactivation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  deactivateMember(@Req() req: CompanyStaffRequest, @Param('companyId') companyId: string, @Param('userId') userId: string, @Body() body: unknown) {
    return this.onboarding.deactivateMember(req.user!, companyId, userId, body);
  }

  @Get('company-users/me/profile')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  getMyCompanyProfile(@Req() req: CompanyStaffRequest) {
    return this.onboarding.getMyCompanyProfile(req.user!);
  }

  @Patch('company-users/me/profile')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COMPANY_USER')
  patchMyCompanyProfile(@Req() req: CompanyStaffRequest, @Body() body: unknown) {
    return this.onboarding.patchMyCompanyProfile(req.user!, body);
  }

  @Get('account-activations/:token')
  getActivation(@Param('token') token: string) {
    return this.onboarding.getActivation(token);
  }

  @Post('account-activations/:token')
  @HttpCode(200)
  activateAccount(@Param('token') token: string, @Body() body: unknown) {
    return this.onboarding.activateAccount(token, body);
  }
}
