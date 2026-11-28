import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { FilesService } from './files.service.js';

type AuthenticatedRequest = Request & { user?: { id: string; role: string } };

@Controller('api/v1/files')
@UseGuards(JwtAuthGuard)
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post('uploads')
  async createUpload(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (
      (body as Record<string, unknown> | null)?.purpose === 'ALLOWLIST_CSV' &&
      !['PORTAL_HR', 'MASTER_ADMIN'].includes(request.user!.role)
    ) {
      throw new ForbiddenException('Only HiLabs staff may upload an allowlist CSV');
    }
    const result = await this.filesService.createUpload(
      request.user!.id,
      body,
      idempotencyKey,
    );
    if (result.replayed) response.setHeader('Idempotent-Replayed', 'true');
    return { data: result.data };
  }

  @Post(':fileId/complete')
  @HttpCode(202)
  completeUpload(
    @Req() request: AuthenticatedRequest,
    @Param('fileId') fileId: string,
  ) {
    return this.filesService.completeUpload(request.user!.id, fileId);
  }

  @Get(':fileId')
  getFile(@Req() request: AuthenticatedRequest, @Param('fileId') fileId: string) {
    return this.filesService.getFile(request.user!.id, fileId);
  }

  @Get(':fileId/download')
  getDownloadUrl(
    @Req() request: AuthenticatedRequest,
    @Param('fileId') fileId: string,
  ) {
    return this.filesService.getDownloadUrl(request.user!.id, fileId);
  }

  @Delete(':fileId')
  @HttpCode(204)
  deleteFile(
    @Req() request: AuthenticatedRequest,
    @Param('fileId') fileId: string,
  ) {
    return this.filesService.deleteFile(request.user!.id, fileId);
  }
}
