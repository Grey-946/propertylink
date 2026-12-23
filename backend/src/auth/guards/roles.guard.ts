import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';

import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';

import {
  ROLES_KEY,
} from '../decorators/roles.decorator';
import {
  PERMISSIONS_KEY,
} from '../decorators/permissions.decorator';
import { Permission } from '../permissions';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
  ) {}

  canActivate(
    context: ExecutionContext,
  ): boolean {
    const requiredRoles =
      this.reflector.getAllAndOverride<Role[]>(
        ROLES_KEY,
        [
          context.getHandler(),
          context.getClass(),
        ],
      );

    const requiredPermissions =
      this.reflector.getAllAndOverride<Permission[]>(
        PERMISSIONS_KEY,
        [
          context.getHandler(),
          context.getClass(),
        ],
      );

    const request =
      context.switchToHttp().getRequest();

    const user = request.user as
      | {
          role?: Role;
          permissions?: string[];
        }
      | undefined;

    if (!user?.role) {
      return false;
    }

    // ADMIN role bypasses permission checks (full access)
    const isAdmin = user.role === Role.ADMIN;

    // Permission check (when permissions are required they are the gate;
    // ADMIN bypasses, non-ADMIN must hold all required permissions).
    if (requiredPermissions?.length) {
      if (isAdmin) {
        return true;
      }

      const granted = user.permissions ?? [];

      if (!requiredPermissions.every((p) => granted.includes(p))) {
        throw new ForbiddenException(
          'You do not have permission to perform this action',
        );
      }

      return true;
    }

    // Role check (no permissions required)
    if (requiredRoles?.length && !requiredRoles.includes(user.role)) {
      return false;
    }

    return true;
  }
}
