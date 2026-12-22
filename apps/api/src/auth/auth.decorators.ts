import {
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import type { AuthUser, Department, UserRole } from '@one-inbox/shared';
import type { Request } from 'express';
import { DEPARTMENTS_KEY, IS_PUBLIC_KEY, ROLES_KEY } from './auth.constants';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const Departments = (...departments: Department[]) =>
  SetMetadata(DEPARTMENTS_KEY, departments);

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new Error('CurrentUser used on unauthenticated request');
    }
    return request.user;
  },
);
