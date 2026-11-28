import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  UseGuards,
  Req,
  Headers,
  Res,
} from '@nestjs/common';

import type { Request, Response } from 'express';

import { StudentService } from './student.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

// Existing student routes
@Controller('api/v1/student')
export class StudentController {
  constructor(
    private readonly studentService: StudentService,
  ) {}

  // GET STUDENT PROFILE
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('STUDENT')
  @Get('profile')
  async getProfile(
    @Req() request: Request & { user?: any },
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.studentService.getProfile(
      request.user!.id,
    );

    const etag = result.data?.profile_etag;

    if (etag) {
      response.setHeader('ETag', `"${etag}"`);
    }

    return result;
  }

  // CREATE STUDENT PROFILE
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('STUDENT')
  @Post('profile')
  createProfile(
    @Req() request: Request & { user?: any },
    @Body()
    body: {
      full_name: string;
      phone?: string;
      headline?: string;
      bio?: string;
      location?: string;
    },
  ) {
    return this.studentService.createProfile(
      request.user!.id,
      body,
    );
  }
}

// PRD-compliant student profile routes
@Controller('api/v1/students/me')
export class StudentProfileController {
  constructor(
    private readonly studentService: StudentService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('STUDENT')
  @Get('profile')
  async getOwnProfile(
    @Req() request: Request & { user?: any },
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.studentService.getProfile(request.user!.id);
    const etag = result.data?.profile_etag;
    if (etag) response.setHeader('ETag', `"${etag}"`);
    return result;
  }

  // UPDATE STUDENT PROFILE
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('STUDENT')
  @Patch('profile')
  async updateProfile(
    @Req() request: Request & { user?: any },
    @Headers('if-match') ifMatch: string,
    @Body() body: Record<string, any>,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.studentService.updateProfile(
      request.user!.id,
      body,
      ifMatch,
    );

    const etag = result.data?.profile_etag;

    if (etag) {
      response.setHeader('ETag', `"${etag}"`);
    }

    return result;
  }
}
