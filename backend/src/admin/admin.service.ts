import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async suspendUser(
    userId: string,
    actorId?: string,
    reason?: string,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, accountStatus: true },
    });

    if (!target) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          accountStatus: 'SUSPENDED',
        },
      });

      await tx.userSession.updateMany({
        where: {
          userId,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorId ?? null,
          action: 'ADMIN_USER_SUSPENDED',
          entity: 'User',
          entityId: user.id,
          metadata: {
            reason: reason ?? null,
            previousStatus: target.accountStatus,
            suspendedAt: new Date().toISOString(),
          },
        },
      });
    });

    return {
      message: 'Account suspended',
      userId: target.id,
    };
  }

  async setUserPermissions(
    userId: string,
    permissions: string[],
    actorId?: string,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });

    if (!target) {
      throw new NotFoundException('User not found');
    }

    if (target.role === 'ADMIN') {
      // Prevent modifying another admin's permissions (avoid lockout / escalation).
      throw new ForbiddenException('Cannot modify permissions of an ADMIN user');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: { permissions },
        select: { id: true, role: true, permissions: true },
      });

      await tx.auditLog.create({
        data: {
          userId: actorId ?? null,
          action: 'ADMIN_USER_PERMISSIONS_UPDATED',
          entity: 'User',
          entityId: user.id,
          metadata: { permissions },
        },
      });

      return user;
    });

    return {
      message: 'Permissions updated',
      userId: updated.id,
      permissions: updated.permissions,
    };
  }

  async getUserPermissions(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, permissions: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }
}