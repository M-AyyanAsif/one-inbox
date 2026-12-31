import crypto from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IpRateLimiter } from '../common/rate-limit';

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

@Injectable()
export class McpRateLimitGuard implements CanActivate {
  private readonly limiter = new IpRateLimiter(
    60 * 1000,
    60,
    'Too many MCP requests. Please try again later.',
  );

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    this.limiter.consume(
      http.getRequest<Request>(),
      http.getResponse<Response>(),
    );
    return true;
  }
}

@Injectable()
export class McpTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expectedToken = process.env.MCP_TOKEN?.trim();
    if (!expectedToken) {
      throw new UnauthorizedException('MCP token is not configured');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const authHeader = request.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer token');
    }

    const providedToken = authHeader.slice('Bearer '.length).trim();
    if (!providedToken) {
      throw new UnauthorizedException('Missing Bearer token');
    }

    const match = crypto.timingSafeEqual(
      sha256(providedToken),
      sha256(expectedToken),
    );
    if (!match) {
      throw new UnauthorizedException('Invalid MCP token');
    }

    return true;
  }
}
