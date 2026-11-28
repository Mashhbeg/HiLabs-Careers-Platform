import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { RolesGuard } from './roles.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { AuthTestController } from './auth-test.controller.js';
import { EmailModule } from '../email/email.module.js';

const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret) {
  throw new Error(
    'JWT_SECRET is missing. Check that the backend .env file is loaded.',
  );
}

@Global()
@Module({
  imports: [
    EmailModule,
    JwtModule.register({
      secret: jwtSecret,
      signOptions: {
        expiresIn: '10m',
      },
    }),
  ],
  controllers: [AuthController, AuthTestController],
  providers: [AuthService, JwtAuthGuard, RolesGuard],
  // Controllers use @UseGuards(JwtAuthGuard) in feature modules. Re-exporting
  // JwtModule makes JwtService visible when Nest constructs those guards in
  // the feature module context.
  exports: [AuthService, JwtModule, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
