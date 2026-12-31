import { HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';

export class IpRateLimiter {
  private readonly attempts = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(
    private readonly windowMs: number,
    private readonly maxAttempts: number,
    private readonly message: string,
  ) {}

  consume(request: Request, response: Response): void {
    const key = request.ip || request.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = this.attempts.get(key);

    if (!existing || now >= existing.resetAt) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }

    if (existing.count >= this.maxAttempts) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      );
      response.setHeader('Retry-After', String(retryAfterSeconds));
      throw new HttpException(this.message, HttpStatus.TOO_MANY_REQUESTS);
    }

    existing.count += 1;
  }
}
