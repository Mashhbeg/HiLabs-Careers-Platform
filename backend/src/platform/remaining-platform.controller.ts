import { Body, Controller, Get, Headers, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RemainingPlatformService } from './remaining-platform.service.js';

type R = Request & {user?:{id:string;role:string}};
@Controller('api/v1')
@UseGuards(JwtAuthGuard,RolesGuard)
export class RemainingPlatformController {
  constructor(private readonly service:RemainingPlatformService){}
  @Post('admin/students/:studentId/reapply-grants') @Roles('PORTAL_HR','MASTER_ADMIN')
  grant(@Req() r:R,@Param('studentId') id:string,@Headers('idempotency-key') key:string|undefined,@Body() body:unknown,@Res({passthrough:true}) res:Response){return this.service.createReapplyGrant(r.user!,id,body,key).then(v=>{if(v.replayed)res.setHeader('Idempotent-Replayed','true');return v;});}
  @Get('admin/audit-logs') @Roles('PORTAL_HR','MASTER_ADMIN') audit(@Req() r:R,@Query() q:Record<string,unknown>){return this.service.auditLogs(r.user!,q);}
  @Post('admin/overrides') @Roles('PORTAL_HR','MASTER_ADMIN') override(@Req() r:R,@Body() body:unknown){return this.service.override(r.user!,body);}
  @Get('admin/feature-flags') @Roles('PORTAL_HR','MASTER_ADMIN') async flags(@Req() r:R,@Res({passthrough:true}) res:Response){const x=await this.service.getFlags(r.user!);res.setHeader('ETag',x.etag);return {data:x.data};}
  @Patch('admin/feature-flags/:flagKey') @Roles('PORTAL_HR','MASTER_ADMIN') async patchFlag(@Req() r:R,@Param('flagKey') key:string,@Headers('if-match') etag:string|undefined,@Body() body:unknown,@Res({passthrough:true}) res:Response){const x=await this.service.patchFlag(r.user!,key,body,etag);res.setHeader('ETag',x.etag);return {data:x.data};}
  @Get('admin/metrics') @Roles('PORTAL_HR','MASTER_ADMIN') metrics(@Req() r:R){return this.service.metrics(r.user!);}
  @Get('admin/search-filters') @Roles('PORTAL_HR','MASTER_ADMIN') async filters(@Req() r:R,@Res({passthrough:true}) res:Response){const x=await this.service.getSearchFilters(r.user!);res.setHeader('ETag',x.etag);return {data:x.data};}
  @Put('admin/search-filters') @Roles('PORTAL_HR','MASTER_ADMIN') async putFilters(@Req() r:R,@Headers('if-match') etag:string|undefined,@Body() body:unknown,@Res({passthrough:true}) res:Response){const x=await this.service.putSearchFilters(r.user!,body,etag);res.setHeader('ETag',x.etag);return {data:x.data};}
  @Get('companies/:companyId/support-messages') @Roles('COMPANY_USER','PORTAL_HR','MASTER_ADMIN') messages(@Req() r:R,@Param('companyId') id:string){return this.service.listSupport(r.user!,id);}
  @Post('companies/:companyId/support-messages') @Roles('COMPANY_USER','PORTAL_HR','MASTER_ADMIN') createMessage(@Req() r:R,@Param('companyId') id:string,@Body() body:unknown){return this.service.createSupport(r.user!,id,body);}
}
