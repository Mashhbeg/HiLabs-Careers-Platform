import { Body, Controller, Get, Headers, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { PlatformService } from './platform.service.js';

type AuthRequest = Request & { user?: { id: string; email: string; role: string } };

@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('companies/:companyId/talent')
  @Roles('COMPANY_USER', 'PORTAL_HR', 'MASTER_ADMIN')
  talent(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Query() query: Record<string, unknown>) {
    return this.platform.searchTalent(req.user!, companyId, query);
  }

  @Get('students/:studentId/public-profile')
  @Roles('COMPANY_USER', 'PORTAL_HR', 'MASTER_ADMIN')
  publicProfile(@Req() req: AuthRequest, @Param('studentId') studentId: string) {
    return this.platform.publicStudentProfile(req.user!, studentId);
  }

  @Get('notifications')
  notifications(@Req() req: AuthRequest, @Query() query: Record<string, unknown>) {
    return this.platform.listNotifications(req.user!, query);
  }

  @Get('notifications/unread-count')
  unreadCount(@Req() req: AuthRequest) { return this.platform.unreadCount(req.user!); }

  @Post('notifications/:notificationId/read')
  markRead(@Req() req: AuthRequest, @Param('notificationId') id: string) { return this.platform.markNotificationRead(req.user!, id); }

  @Get('students/me/preferences')
  @Roles('STUDENT')
  async getPreferences(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.platform.getPreferences(req.user!);
    res.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Put('students/me/preferences')
  @Roles('STUDENT')
  async putPreferences(@Req() req: AuthRequest, @Body() body: unknown, @Headers('if-match') ifMatch: string | undefined, @Res({ passthrough: true }) res: Response) {
    const result = await this.platform.updatePreferences(req.user!, body, ifMatch);
    res.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Post('admin/staff')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  createStaff(@Req() req: AuthRequest, @Body() body: unknown) { return this.platform.createStaff(req.user!, body); }

  @Get('admin/staff')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  listStaff(@Req() req: AuthRequest, @Query() query: Record<string, unknown>) { return this.platform.listStaff(req.user!, query); }

  @Post('admin/staff/:userId/deactivation')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  deactivateStaff(@Req() req: AuthRequest, @Param('userId') userId: string, @Body() body: unknown) { return this.platform.setStaffActive(req.user!, userId, false, body); }

  @Post('admin/staff/:userId/reactivation')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  reactivateStaff(@Req() req: AuthRequest, @Param('userId') userId: string, @Body() body: unknown) { return this.platform.setStaffActive(req.user!, userId, true, body); }

  @Put('admin/companies/:companyId/assignment')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  assignCompany(@Req() req: AuthRequest, @Param('companyId') companyId: string, @Body() body: unknown) { return this.platform.assignCompany(req.user!, companyId, body); }

  @Get('admin/platform-settings')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  async getSettings(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.platform.getSettings(req.user!);
    res.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Patch('admin/platform-settings')
  @Roles('PORTAL_HR', 'MASTER_ADMIN')
  async patchSettings(@Req() req: AuthRequest, @Body() body: unknown, @Headers('if-match') ifMatch: string | undefined, @Res({ passthrough: true }) res: Response) {
    const result = await this.platform.patchSettings(req.user!, body, ifMatch);
    res.setHeader('ETag', result.etag);
    return { data: result.data };
  }
}
