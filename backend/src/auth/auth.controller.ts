import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Req,
  Res,
  GoneException,
  HttpCode,
  UseGuards,
} from '@nestjs/common';

import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@Req() request: Request & { user?: { id: string; email: string; role: string } }) {
    return this.authService.getMe(request.user!);
  }

  // REGISTER
  @Post('register')
  async register(
    @Body() body: { email: string; password: string },
  ) {
    void body;
    throw new GoneException({
      statusCode: 410,
      error: 'Gone',
      code: 'REGISTRATION_FLOW_CHANGED',
      message: 'Use POST /api/v1/student-registrations to register with an invitation link.',
    });
  }

  // VERIFY EMAIL
  @Get('verify-email')
  async verifyEmail(
    @Query('token') token: string,
  ) {
    return this.authService.verifyEmail(token);
  }

  @Post('email-verification/confirm')
  @HttpCode(200)
  async confirmEmailVerification(@Body() body: { token: string }) {
    return this.authService.verifyEmail(body?.token);
  }

  @Post('email-verification/resend')
  @HttpCode(202)
  async resendEmailVerification(@Body() body: { email: string }) {
    return this.authService.resendVerification(body?.email, true);
  }

  // RESEND VERIFICATION LINK
  @Post('resend-verification')
  async resendVerification(
    @Body() body: { email: string },
  ) {
    return this.authService.resendVerification(
      body.email,
    );
  }

  // LOGIN
  @Post('login')
  async login(
    @Body() body: { email: string; password: string },
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.authService.login(
      body.email,
      body.password,
      response,
    );
  }

  // REFRESH ACCESS TOKEN
  @Post('refresh')
  async refresh(
    @Req() request: Request,
    @Body() body: { expectedUserId?: string } | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const cookieName =
      process.env.NODE_ENV === 'production'
        ? '__Host-refresh'
        : 'refresh_token';

    const refreshToken = request.cookies?.[cookieName];

    return this.authService.refresh(
      refreshToken,
      response,
      body?.expectedUserId,
    );
  }

  // LOGOUT
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const cookieName =
      process.env.NODE_ENV === 'production'
        ? '__Host-refresh'
        : 'refresh_token';

    const refreshToken = request.cookies?.[cookieName];

    return this.authService.logout(
      refreshToken,
      response,
    );
  }

  @Post('logout-all')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  async logoutAll(
    @Req() request: Request & { user?: { id: string; email: string; role: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.authService.logoutAll(request.user!, response);
  }

  @Post('password-reset/request')
  @HttpCode(202)
  async requestPasswordReset(@Body() body: { email?: string }) {
    return this.authService.requestPasswordReset(body?.email);
  }

  @Post('password-reset/confirm')
  @HttpCode(200)
  async confirmPasswordReset(@Body() body: { token?: string; password?: string; newPassword?: string }) {
    return this.authService.confirmPasswordReset(body?.token, body?.newPassword ?? body?.password);
  }

  @Post('password/change')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @Req() request: Request & { user?: { id: string; email: string; role: string } },
    @Body() body: { currentPassword?: string; newPassword?: string },
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.authService.changePassword(request.user!, body?.currentPassword, body?.newPassword, response);
  }
}
