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
import { ProjectService } from './project.service.js';

type AuthenticatedRequest = Request & { user?: { id: string; role: string } };

@Controller('api/v1/students/me/projects')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class ProjectController {
  constructor(private readonly projectService: ProjectService) {}

  @Get()
  getProjects(
    @Req() request: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.projectService.getProjects(request.user!.id, limit, cursor);
  }

  @Post()
  addProject(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.projectService.addProject(request.user!.id, body);
  }

  @Patch(':projectId')
  updateProject(
    @Req() request: AuthenticatedRequest,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    return this.projectService.updateProject(request.user!.id, projectId, body);
  }

  @Delete(':projectId')
  @HttpCode(204)
  deleteProject(
    @Req() request: AuthenticatedRequest,
    @Param('projectId') projectId: string,
  ) {
    return this.projectService.deleteProject(request.user!.id, projectId);
  }
}
