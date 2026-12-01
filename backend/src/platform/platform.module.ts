import { Module } from '@nestjs/common';
import { PlatformController } from './platform.controller.js';
import { PlatformService } from './platform.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { RemainingPlatformController } from './remaining-platform.controller.js';
import { RemainingPlatformService } from './remaining-platform.service.js';

@Module({ imports: [AuthModule], controllers: [PlatformController, RemainingPlatformController], providers: [PlatformService, RemainingPlatformService] })
export class PlatformModule {}
