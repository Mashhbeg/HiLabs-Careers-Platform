import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Patch,
  Param,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SkillsService } from './skills.service.js';

type AuthenticatedRequest = Request & { user?: { id: string; role: string } };

@Controller('api/v1/skills')
@UseGuards(JwtAuthGuard)
export class SkillsCatalogController {
  constructor(private readonly skillsService: SkillsService) {}

  @Get()
  getCatalog() {
    return this.skillsService.getCatalog();
  }
}

@Controller('api/v1/students/me/skills')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class StudentSkillsController {
  constructor(private readonly skillsService: SkillsService) {}

  @Get()
  async getStudentSkills(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.skillsService.getStudentSkills(request.user!.id);
    response.setHeader('ETag', result.etag);
    return { data: result.data };
  }

  @Put()
  async replaceStudentSkills(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.skillsService.replaceStudentSkills(
      request.user!.id,
      body,
      ifMatch,
    );
    response.setHeader('ETag', result.etag);
    return { message: result.message, data: result.data };
  }
}

@Controller('api/v1/admin/skills')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('PORTAL_HR', 'MASTER_ADMIN')
export class AdminSkillsController {
  constructor(private readonly skillsService: SkillsService) {}

  @Post()
  addCatalogSkill(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    return this.skillsService.addCatalogSkill(
      request.user!.id,
      request.user!.role,
      body,
    );
  }

  @Patch(':skillId')
  renameCatalogSkill(@Req() request: AuthenticatedRequest, @Param('skillId') skillId: string, @Body() body: unknown) {
    return this.skillsService.renameCatalogSkill(request.user!.id, request.user!.role, skillId, body);
  }
}
