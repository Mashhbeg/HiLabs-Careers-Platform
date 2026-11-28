import {
  Controller,
  Get,
  UseGuards,
  Req,
} from '@nestjs/common';

import type { Request } from 'express';

import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { Roles } from './roles.decorator.js';

@Controller('api/v1/test')
export class AuthTestController {
  @UseGuards(JwtAuthGuard)
  @Get('protected')
  protectedRoute(
    @Req() request: Request & { user?: any },
  ) {
    return {
      message: 'You accessed a protected route successfully',
      user: request.user,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('STUDENT')
  @Get('student-only')
  studentOnlyRoute(
    @Req() request: Request & { user?: any },
  ) {
    return {
      message: 'You accessed a STUDENT-only route successfully',
      user: request.user,
    };
  }
}