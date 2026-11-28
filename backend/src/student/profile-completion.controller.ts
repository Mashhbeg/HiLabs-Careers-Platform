import {
  Controller,
  Get,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ProfileCompletionService } from './profile-completion.service.js';

type AuthenticatedRequest = Request & {
  user?: { id: string; role: string };
};

@Controller('api/v1/students/me/profile/completion')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('STUDENT')
export class ProfileCompletionController {
  constructor(
    private readonly completionService: ProfileCompletionService,
  ) {}

  @Get()
  getCompletion(@Req() request: AuthenticatedRequest) {
    return this.completionService.getCompletion(request.user!.id);
  }
}
