import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from './database/database.service.js';

@Controller()
export class AppController {
  constructor(private readonly database: DatabaseService) {}

  @Get('health/live')
  live() {
    return {
      status: 'ok',
      message: 'HiLabs Careers API is running',
    };
  }

  @Get('health/ready')
  async ready() {
    console.log(
      'DATABASE_URL loaded:',
      Boolean(process.env.DATABASE_URL),
    );

    try {
      await this.database.query('SELECT 1');

      return {
        status: 'ok',
        message: 'HiLabs Careers API is ready',
        database: 'connected',
      };
    } catch (error) {
      console.error('Database connection error:', error);

      throw new ServiceUnavailableException({
        status: 'error',
        message: 'Database connection failed',
        database: 'disconnected',
      });
    }
  }
}
