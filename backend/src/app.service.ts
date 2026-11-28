import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { createDatabasePool } from './database/pg-pool.js';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';

const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly pool = createDatabasePool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
      rejectUnauthorized: false,
    },
  }, 'AppService');

  constructor(private readonly jwtService: JwtService) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private generateRefreshToken(): string {
    return randomBytes(32).toString('hex');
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

    const existingUser = await this.pool.query(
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

    const result = await this.pool.query(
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

    const result = await this.pool.query(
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

  // TEMPORARY: RESEND EMAIL VERIFICATION
  async resendVerification(email: string) {
    if (!email) {
      throw new BadRequestException('Email is required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await this.pool.query(
      `SELECT id, email, email_verified_at
       FROM public.users
       WHERE email = $1
       LIMIT 1`,
      [normalizedEmail],
    );

    if (existingUser.rows.length === 0) {
      throw new BadRequestException('User is not registered');
    }

    const user = existingUser.rows[0];

    if (user.email_verified_at) {
      return { message: 'Email is already verified' };
    }

    const verificationToken = randomBytes(32).toString('hex');
    const verificationTokenHash = this.hashToken(verificationToken);

    const verificationExpiresAt = new Date(
      Date.now() + 24 * 60 * 60 * 1000,
    );

    await this.pool.query(
      `UPDATE public.users
       SET email_verification_token_hash = $1,
           email_verification_expires_at = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [verificationTokenHash, verificationExpiresAt, user.id],
    );

    const verificationLink =
      `http://localhost:3000/api/v1/auth/verify-email?token=${verificationToken}`;

    return {
      message: 'A new verification link has been generated',
      verificationLink,
    };
  }

  // LOGIN: create access token + refresh session
  async login(
    email: string,
    password: string,
    response: any,
  ) {
    if (!email || !password) {
      throw new BadRequestException('Email and password are required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const result = await this.pool.query(
      `SELECT id, email, password_hash, role, email_verified_at
       FROM public.users
       WHERE email = $1
       LIMIT 1`,
      [normalizedEmail],
    );

    if (result.rows.length === 0) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = result.rows[0];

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

    await this.pool.query(
      `INSERT INTO public.refresh_sessions (
         user_id,
         token_hash,
         expires_at
       )
       VALUES ($1, $2, $3)`,
      [user.id, refreshTokenHash, refreshExpiresAt],
    );

    response.cookie('__Host-refresh', refreshToken, {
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

  // REFRESH: rotate refresh token
  async refresh(refreshToken: string, response: any) {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is missing');
    }

    const oldTokenHash = this.hashToken(refreshToken);

    const sessionResult = await this.pool.query(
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

    // Reuse detection: revoke the whole token family.
    if (session.revoked_at) {
      await this.pool.query(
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
      await this.pool.query(
        `UPDATE public.refresh_sessions
         SET revoked_at = NOW()
         WHERE id = $1`,
        [session.id],
      );

      throw new UnauthorizedException('Refresh token has expired');
    }

    const userResult = await this.pool.query(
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

    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      const newSessionResult = await client.query(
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

      const newSessionId = newSessionResult.rows[0].id;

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
        await client.query('ROLLBACK');
        throw new UnauthorizedException(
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

    response.cookie('__Host-refresh', newRefreshToken, {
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

      await this.pool.query(
        `UPDATE public.refresh_sessions
         SET revoked_at = NOW()
         WHERE token_hash = $1
           AND revoked_at IS NULL`,
        [tokenHash],
      );
    }

    response.clearCookie('__Host-refresh', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
    });

    return {
      message: 'Logged out successfully',
    };
  }
}
