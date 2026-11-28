import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EmailModule } from '../email/email.module.js';
import { P1Controller } from './p1.controller.js';
import { P1Service } from './p1.service.js';

@Module({ imports: [AuthModule, EmailModule], controllers: [P1Controller], providers: [P1Service] })
export class P1Module {}
