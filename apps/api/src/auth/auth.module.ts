import { Module } from '@nestjs/common';
import { AccessGuard } from './access.guard';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { LoginRateLimitGuard } from './login-rate-limit.guard';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, AccessGuard, LoginRateLimitGuard],
  exports: [AuthService, AuthGuard, AccessGuard],
})
export class AuthModule {}
