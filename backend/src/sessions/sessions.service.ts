import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import {
  randomBytes,
  createHash,
  timingSafeEqual,
} from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private generateSecret(): string {
    return randomBytes(48).toString('base64url');
  }

  async createSession(
    userId: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const secret = this.generateSecret();

    const session = await this.prisma.userSession.create({
      data: {
        userId,
        refreshTokenHash: this.hashToken(secret),
        userAgent,
        ipAddress,
        expiresAt: new Date(
          Date.now() + 7 * 24 * 60 * 60 * 1000,
        ),
      },
    });

    return {
      sessionId: session.id,
      refreshToken: `${session.id}.${secret}`,
    };
  }

  async rotateSession(token: string) {
    const [sessionId, secret, extra] = token.split('.');

    if (!sessionId || !secret || extra) {
      throw new UnauthorizedException('Invalid session');
    }

    const session = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
      include: {
        user: {
          select: {
            id: true,
            emailVerified: true,
            accountStatus: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.user.emailVerified ||
      session.user.accountStatus !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Session expired');
    }

    const providedHash = Buffer.from(
      this.hashToken(secret),
      'hex',
    );

    const storedHash = Buffer.from(
      session.refreshTokenHash,
      'hex',
    );

    if (
      providedHash.length !== storedHash.length ||
      !timingSafeEqual(providedHash, storedHash)
    ) {
      throw new UnauthorizedException('Invalid session');
    }

    const newSecret = this.generateSecret();

    const newHash = this.hashToken(newSecret);

    // Only one concurrent request can rotate this token.
    const updated = await this.prisma.userSession.updateMany({
      where: {
        id: sessionId,
        refreshTokenHash: session.refreshTokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        refreshTokenHash: newHash,
        lastUsedAt: new Date(),
      },
    });

    if (updated.count !== 1) {
      throw new UnauthorizedException(
        'Session rotation failed',
      );
    }

    return {
      userId: session.userId,
      sessionId,
      refreshToken: `${sessionId}.${newSecret}`,
    };
  }

  async revokeSession(
    sessionId: string,
    userId?: string,
  ) {
    await this.prisma.userSession.updateMany({
      where: {
        id: sessionId,
        ...(userId ? { userId } : {}),
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return {
      message: 'Session revoked successfully',
    };
  }

  async revokeAllSessions(userId: string) {
    await this.prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return {
      message: 'All sessions revoked successfully',
    };
  }

  async getUserSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
      },
      orderBy: {
        lastUsedAt: 'desc',
      },
    });
  }
}