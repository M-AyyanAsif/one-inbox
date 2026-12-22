import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { healthResponseSchema } from '@one-inbox/shared';
import type { Response } from 'express';
import { Public } from '../auth/auth.decorators';
import { checkDbConnection } from '../db';

@Controller()
export class HealthController {
  @Public()
  @Get('health')
  async getHealth(@Res() res: Response): Promise<void> {
    try {
      await checkDbConnection();
      const payload = healthResponseSchema.parse({ ok: true, db: 'ok' });
      res.status(HttpStatus.OK).json(payload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Database connection failed';
      const payload = healthResponseSchema.parse({
        ok: false,
        db: 'error',
        error: message,
      });
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json(payload);
    }
  }
}
