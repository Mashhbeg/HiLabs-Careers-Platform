import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';

import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { EmailOutboxService } from '../email/email-outbox.service.js';
import { DatabaseService } from '../database/database.service.js';
import { DevMailboxService } from '../student-onboarding/dev-mailbox.service.js';

const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly emailOutbox: EmailOutboxService,
    private readonly devMailbox: DevMailboxService,
  ) {}

  async getMe(user: { id: string; email: string; role: string }) {
    const base: Record<string, unknown> = { id: user.id, email: user.email, role: user.role };
    if (user.role === 'COMPANY_USER') {
      const client = await this.database.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `SELECT set_config('app.user_id',$1,true),set_config('app.role',$2,true)`,
          [user.id,user.role],
        );
        const result = await client.query<{ companyId: string; membershipRole: string; companyDomainStatus: string }>(
          `SELECT m.company_id AS "companyId",m.role AS "membershipRole",
            CASE WHEN bool_or(d.status='VERIFIED' AND split_part(u.email,'@',2)=d.domain)
              THEN 'COMPANY_DOMAIN' ELSE 'PERSONAL_EMAIL' END AS "companyDomainStatus"
           FROM public.users u JOIN public.company_memberships m ON m.user_id=u.id
           LEFT JOIN public.company_domains d ON d.company_id=m.company_id
           WHERE u.id=$1 AND m.status='ACTIVE' GROUP BY m.company_id,m.role,u.email LIMIT 1`, [user.id],
        );
        if (result.rows[0]) Object.assign(base, result.rows[0]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }
    return { data: base };
  }

  // TOKEN HELPERS

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private generateRefreshToken(): string {
    return randomBytes(32).toString('hex');
  }

  private getRefreshCookieName(): string {
    return process.env.NODE_ENV === 'production'
      ? '__Host-refresh'
      : 'refresh_token';
  }

  private async createAccessToken(user: {
    id: string;
    email: string;
    role: string;
  }): Promise<string> {
    return this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
  }

  // STUDENT REGISTRATION

  async register(email: string, password: string) {
    if (!email || !password) {
      throw new BadRequestException('Email and password are required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (password.length < 8) {
      throw new BadRequestException(
        'Password must be at least 8 characters long',
      );
    }

    const existingUser = await this.database.query(
      'SELECT id FROM public.users WHERE email = $1',
      [normalizedEmail],
    );

    if (existingUser.rows.length > 0) {
      throw new BadRequestException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const verificationToken = randomBytes(32).toString('hex');
    const verificationTokenHash = this.hashToken(verificationToken);

    const verificationExpiresAt = new Date(
      Date.now() + 24 * 60 * 60 * 1000,
    );

    const result = await this.database.query(
      `INSERT INTO public.users (
        email,
        password_hash,
        role,
        email_verification_token_hash,
        email_verification_expires_at
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, email, role, email_verified_at, created_at`,
      [
        normalizedEmail,
        passwordHash,
        'STUDENT',
        verificationTokenHash,
        verificationExpiresAt,
      ],
    );

    // Development-only link until email delivery is configured.
    const verificationLink =
      `http://localhost:3000/api/v1/auth/verify-email?token=${verificationToken}`;

    return {
      message: 'Registration successful. Please verify your email.',
      user: result.rows[0],
      verificationLink,
    };
  }

  // VERIFY EMAIL

  async verifyEmail(token: string) {
    if (!token) {
      throw new BadRequestException('Verification token is required');
    }

    const tokenHash = this.hashToken(token);

    const result = await this.database.query(
      `UPDATE public.users
       SET email_verified_at = NOW(),
           email_verification_token_hash = NULL,
           email_verification_expires_at = NULL,
           updated_at = NOW()
       WHERE email_verification_token_hash = $1
         AND email_verification_expires_at > NOW()
         AND email_verified_at IS NULL
       RETURNING id, email, role, email_verified_at`,
      [tokenHash],
    );

    if (result.rows.length === 0) {
      throw new UnauthorizedException(
        'Verification link is invalid, expired, or already used',
      );
    }

    return {
      message: 'Email verified successfully',
      user: result.rows[0],
    };
  }

  // RESEND EMAIL VERIFICATION

  async resendVerification(email: string, genericResponse = false) {
    if (!email) {
      throw new BadRequestException('Email is required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await this.database.query(
      `SELECT id, email, email_verified_at
       FROM public.users
       WHERE email = $1
       LIMIT 1`,
      [normalizedEmail],
    );

    if (existingUser.rows.length === 0) {
      if (genericResponse) return { message: 'If the account is eligible, a verification email has been sent.' };
      throw new BadRequestException('User is not registered');
    }

    const user = existingUser.rows[0];

    if (user.email_verified_at) {
      if (genericResponse) return { message: 'If the account is eligible, a verification email has been sent.' };
      return {
        message: 'Email is already verified',
      };
    }

    const verificationToken = randomBytes(32).toString('hex');
    const verificationTokenHash = this.hashToken(verificationToken);

    const verificationExpiresAt = new Date(
      Date.now() + 24 * 60 * 60 * 1000,
    );

    await this.database.query(
      `UPDATE public.users
       SET email_verification_token_hash = $1,
           email_verification_expires_at = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [verificationTokenHash, verificationExpiresAt, user.id],
    );

    const verificationLink =
      `${(process.env.PUBLIC_API_BASE_URL || 'http://localhost:3000/api/v1').replace(/\/$/, '')}/auth/verify-email?token=${encodeURIComponent(verificationToken)}`;

    await this.emailOutbox.enqueue({
      to: normalizedEmail,
      subject: 'Verify your HiLabs Careers email',
      text: `Use this single-use link to verify your email. It expires in 24 hours: ${verificationLink}`,
      category: 'SECURITY',
    });
    this.devMailbox.recordMessage(normalizedEmail, 'email_verification', verificationToken, verificationLink);

    if (genericResponse) {
      return { message: 'If the account is eligible, a verification email has been sent.' };
    }

    return {
      message: 'A new verification link has been generated',
      verificationLink,
    };
  }

  // LOGIN: CREATE ACCESS TOKEN + REFRESH SESSION

  async login(email: string, password: string, response: any) {
    if (!email || !password) {
      throw new BadRequestException('Email and password are required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const result = await this.database.query(
      `SELECT id, email, password_hash, role, email_verified_at,
              COALESCE((to_jsonb(u)->>'is_active')::boolean, true) AS is_active
       FROM public.users u
       WHERE email = $1
       LIMIT 1`,
      [normalizedEmail],
    );

    if (result.rows.length === 0) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = result.rows[0];

    if (user.is_active === false) {
      throw new UnauthorizedException('This account is deactivated');
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash,
    );

    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!user.email_verified_at) {
      throw new UnauthorizedException(
        'Please verify your email before logging in',
      );
    }

    const accessToken = await this.createAccessToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    const refreshToken = this.generateRefreshToken();
    const refreshTokenHash = this.hashToken(refreshToken);

    const refreshExpiresAt = new Date(
      Date.now() + REFRESH_TOKEN_LIFETIME_MS,
    );

    await this.database.query(
      `INSERT INTO public.refresh_sessions (
        user_id,
        token_hash,
        expires_at
      )
      VALUES ($1, $2, $3)`,
      [user.id, refreshTokenHash, refreshExpiresAt],
    );

    response.cookie(this.getRefreshCookieName(), refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: REFRESH_TOKEN_LIFETIME_MS,
    });

    return {
      message: 'Login successful',
      accessToken,
      tokenType: 'Bearer',
      expiresIn: '10m',
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    };
  }

  // REFRESH ACCESS TOKEN: ROTATE REFRESH TOKEN

  async refresh(refreshToken: string, response: any, expectedUserId?: string) {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is missing');
    }

    const oldTokenHash = this.hashToken(refreshToken);

    const sessionResult = await this.database.query(
      `SELECT id, user_id, family_id, expires_at, revoked_at
       FROM public.refresh_sessions
       WHERE token_hash = $1
       LIMIT 1`,
      [oldTokenHash],
    );

    if (sessionResult.rows.length === 0) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const session = sessionResult.rows[0];
    if (expectedUserId !== undefined && session.user_id !== expectedUserId) {
      throw new UnauthorizedException('This refresh session belongs to a different account');
    }

    // Reuse detection: revoke active sessions in this token family.
    if (session.revoked_at) {
      await this.database.query(
        `UPDATE public.refresh_sessions
         SET revoked_at = NOW()
         WHERE family_id = $1
           AND revoked_at IS NULL`,
        [session.family_id],
      );

      throw new UnauthorizedException(
        'Refresh token reuse detected. Please log in again.',
      );
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await this.database.query(
        `UPDATE public.refresh_sessions
         SET revoked_at = NOW()
         WHERE id = $1`,
        [session.id],
      );

      throw new UnauthorizedException('Refresh token has expired');
    }

    const userResult = await this.database.query(
      `SELECT id, email, role
       FROM public.users
       WHERE id = $1
       LIMIT 1`,
      [session.user_id],
    );

    if (userResult.rows.length === 0) {
      throw new UnauthorizedException('User not found');
    }

    const user = userResult.rows[0];

    const newRefreshToken = this.generateRefreshToken();
    const newRefreshTokenHash = this.hashToken(newRefreshToken);

    const newExpiresAt = new Date(
      Date.now() + REFRESH_TOKEN_LIFETIME_MS,
    );

    const client = await this.database.connect();

    try {
      await client.query('BEGIN');

      const insertedSession = await client.query(
        `INSERT INTO public.refresh_sessions (
          user_id,
          token_hash,
          family_id,
          expires_at
        )
        VALUES ($1, $2, $3, $4)
        RETURNING id`,
        [
          user.id,
          newRefreshTokenHash,
          session.family_id,
          newExpiresAt,
        ],
      );

      const newSessionId = insertedSession.rows[0].id;

      const updateResult = await client.query(
        `UPDATE public.refresh_sessions
         SET revoked_at = NOW(),
             last_used_at = NOW(),
             replaced_by_session_id = $1
         WHERE id = $2
           AND revoked_at IS NULL`,
        [newSessionId, session.id],
      );

      if (updateResult.rowCount !== 1) {
        throw new ConflictException(
          'Refresh token has already been used',
        );
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const accessToken = await this.createAccessToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    response.cookie(this.getRefreshCookieName(), newRefreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: REFRESH_TOKEN_LIFETIME_MS,
    });

    return {
      message: 'Token refreshed successfully',
      accessToken,
      tokenType: 'Bearer',
      expiresIn: '10m',
    };
  }

  // LOGOUT

  async logout(refreshToken: string, response: any) {
    if (refreshToken) {
      const tokenHash = this.hashToken(refreshToken);

      await this.database.query(
        `UPDATE public.refresh_sessions
         SET revoked_at = NOW()
         WHERE token_hash = $1
           AND revoked_at IS NULL`,
        [tokenHash],
      );
    }

    response.clearCookie(this.getRefreshCookieName(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
    });

    return {
      message: 'Logged out successfully',
    };
  }

  async logoutAll(user: { id: string; email: string; role: string }, response: any) {
    await this.database.query(
      `UPDATE public.refresh_sessions SET revoked_at=NOW()
       WHERE user_id=$1 AND revoked_at IS NULL`, [user.id],
    );
    response.clearCookie(this.getRefreshCookieName(), {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/',
    });
    await this.emailOutbox.enqueue({
      to: user.email, subject: 'HiLabs Careers: all sessions signed out',
      text: 'All refresh-token sessions for your HiLabs Careers account were signed out. If this was not you, reset your password.',
      category: 'SECURITY',
    });
    return { message: 'All sessions have been signed out' };
  }

  async requestPasswordReset(email?: string) {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalizedEmail || normalizedEmail.length > 320) {
      throw new BadRequestException('A valid email is required');
    }
    const user = await this.database.query<{ id: string; email: string }>(
      'SELECT id,email FROM public.users WHERE email=$1 AND is_active IS TRUE LIMIT 1', [normalizedEmail],
    );
    if (user.rowCount) {
      const token = randomBytes(32).toString('base64url');
      const tokenHash = this.hashToken(token);
      await this.database.query('UPDATE public.password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [user.rows[0].id]);
      await this.database.query(
        `INSERT INTO public.password_reset_tokens(user_id,token_hash,expires_at)
         VALUES($1,$2,now()+interval '15 minutes')`, [user.rows[0].id, tokenHash],
      );
      const base = (process.env.FRONTEND_BASE_URL || process.env.APP_PUBLIC_URL || 'http://localhost:5176').replace(/\/$/, '');
      const link = `${base}/?passwordResetToken=${encodeURIComponent(token)}`;
      await this.emailOutbox.enqueue({
        to: user.rows[0].email, subject: 'Reset your HiLabs Careers password',
        text: `Use this single-use link within 15 minutes to reset your password: ${link}`,
        category: 'SECURITY',
      });
      this.devMailbox.recordMessage(normalizedEmail, 'password_reset', token, link);
    }
    return { message: 'If an active account exists for this email, password-reset instructions have been sent.' };
  }

  async confirmPasswordReset(token?: string, newPassword?: string) {
    if (!token || typeof token !== 'string') throw new BadRequestException('Reset token is required');
    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      throw new BadRequestException('New password must be between 8 and 128 characters');
    }
    const client = await this.database.connect();
    try {
      await client.query('BEGIN');
      const tokenResult = await client.query<{ id: string; user_id: string; email: string }>(
        `SELECT t.id,t.user_id,u.email FROM public.password_reset_tokens t
         JOIN public.users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.used_at IS NULL
         AND t.expires_at>now() AND u.is_active IS TRUE FOR UPDATE OF t`, [this.hashToken(token)],
      );
      if (!tokenResult.rowCount) throw new UnauthorizedException('Reset token is invalid, expired, or already used');
      const hash = await bcrypt.hash(newPassword, 12);
      await client.query('UPDATE public.users SET password_hash=$1,updated_at=now() WHERE id=$2', [hash, tokenResult.rows[0].user_id]);
      await client.query('UPDATE public.password_reset_tokens SET used_at=now() WHERE id=$1', [tokenResult.rows[0].id]);
      await client.query('UPDATE public.refresh_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [tokenResult.rows[0].user_id]);
      await client.query('COMMIT');
      await this.emailOutbox.enqueue({
        to: tokenResult.rows[0].email, subject: 'Your HiLabs Careers password was changed',
        text: 'Your HiLabs Careers password was changed. If this was not you, contact support immediately.', category: 'SECURITY',
      });
      return { message: 'Password reset successfully. Please sign in again.' };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  async changePassword(user: { id: string; email: string; role: string }, currentPassword?: string, newPassword?: string, response?: any) {
    if (!currentPassword || !newPassword || newPassword.length < 8 || newPassword.length > 128) {
      throw new BadRequestException('Current password and a new password (8-128 characters) are required');
    }
    const result = await this.database.query<{ password_hash: string }>('SELECT password_hash FROM public.users WHERE id=$1 AND is_active IS TRUE', [user.id]);
    if (!result.rowCount || !(await bcrypt.compare(currentPassword, result.rows[0].password_hash))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    const hash = await bcrypt.hash(newPassword, 12);
    await this.database.query('UPDATE public.users SET password_hash=$1,updated_at=now() WHERE id=$2', [hash,user.id]);
    await this.database.query('UPDATE public.refresh_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [user.id]);
    if (response) response.clearCookie(this.getRefreshCookieName(), {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/',
    });
    await this.emailOutbox.enqueue({
      to: user.email, subject: 'Your HiLabs Careers password was changed',
      text: 'Your HiLabs Careers password was changed. If this was not you, contact support immediately.', category: 'SECURITY',
    });
    return { message: 'Password changed successfully. Please sign in again.' };
  }
}
