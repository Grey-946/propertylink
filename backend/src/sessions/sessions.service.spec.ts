jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class {
    constructor() {}
  },
}));

jest.mock('@nestjs/common', () => {
  class UnauthorizedException extends Error {
    constructor(message?: string) {
      super(message);
      this.name = 'UnauthorizedException';
    }
  }
  const Injectable = () => () => {};
  return {
    UnauthorizedException,
    Injectable,
    Logger: class {
      log() {}
      error() {}
      warn() {}
      debug() {}
      verbose() {}
    },
  };
});

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from './sessions.service';

describe('SessionsService', () => {
  const prisma = {
    userSession: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
    },
  };

  let service: SessionsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SessionsService(prisma as never);
  });

  function mockSession(overrides: Record<string, unknown> = {}) {
    const secret = randomBytes(48).toString('base64url');
    const hash = createHash('sha256').update(secret).digest('hex');
    return {
      id: 'session-' + randomBytes(4).toString('hex'),
      userId: 'user-1',
      refreshTokenHash: hash,
      userAgent: 'test-agent',
      ipAddress: '127.0.0.1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      lastUsedAt: null,
      user: {
        id: 'user-1',
        emailVerified: true,
        accountStatus: 'ACTIVE',
      },
      ...overrides,
      _secret: secret,
      _hash: hash,
    };
  }

  describe('createSession', () => {
    it('generates independent device sessions for the same user', async () => {
      const s1 = mockSession();
      const s2 = mockSession();
      prisma.userSession.create
        .mockResolvedValueOnce({ id: s1.id, ...s1 })
        .mockResolvedValueOnce({ id: s2.id, ...s2 });

      const r1 = await service.createSession('user-1', 'device-a', '1.1.1.1');
      const r2 = await service.createSession('user-1', 'device-b', '2.2.2.2');

      expect(r1.sessionId).toBe(s1.id);
      expect(r2.sessionId).toBe(s2.id);
      expect(r1.sessionId).not.toBe(r2.sessionId);
      expect(r1.refreshToken).not.toBe(r2.refreshToken);
      expect(prisma.userSession.create).toHaveBeenCalledTimes(2);
      expect(prisma.userSession.create).toHaveBeenNthCalledWith(1, {
        data: {
          userId: 'user-1',
          refreshTokenHash: expect.any(String),
          userAgent: 'device-a',
          ipAddress: '1.1.1.1',
          expiresAt: expect.any(Date),
        },
      });
      expect(prisma.userSession.create).toHaveBeenNthCalledWith(2, {
        data: {
          userId: 'user-1',
          refreshTokenHash: expect.any(String),
          userAgent: 'device-b',
          ipAddress: '2.2.2.2',
          expiresAt: expect.any(Date),
        },
      });
    });
  });

  describe('rotateSession', () => {
    it('rejects an invalid refresh token', async () => {
      await expect(service.rotateSession('not-a-token')).rejects.toThrow(
        'Invalid session',
      );
      await expect(service.rotateSession('a.b.c.d')).rejects.toThrow(
        'Invalid session',
      );
    });

    it('rejects an expired session', async () => {
      const session = mockSession();
      session.expiresAt = new Date(Date.now() - 1000);
      prisma.userSession.findUnique.mockResolvedValue(session as never);

      await expect(
        service.rotateSession(`${session.id}.${session._secret}`),
      ).rejects.toThrow('Session expired');
    });

    it('rejects a revoked session', async () => {
      const session = mockSession();
      session.revokedAt = new Date();
      prisma.userSession.findUnique.mockResolvedValue(session as never);

      await expect(
        service.rotateSession(`${session.id}.${session._secret}`),
      ).rejects.toThrow('Session expired');
    });

    it('rotates a refresh token only once', async () => {
      const session = mockSession();
      const firstHash = session._hash;
      const secondSecret = randomBytes(48).toString('base64url');
      const secondHash = createHash('sha256')
        .update(secondSecret)
        .digest('hex');
      const rotatedSession = {
        ...session,
        refreshTokenHash: secondHash,
      };

      prisma.userSession.findUnique
        .mockResolvedValueOnce(session as never)
        .mockResolvedValueOnce(rotatedSession as never);
      prisma.userSession.updateMany.mockResolvedValue({ count: 1 });

      const token = `${session.id}.${session._secret}`;
      await expect(service.rotateSession(token)).resolves.toBeDefined();

      // The update for the first rotation must have matched the original hash.
      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: {
          id: session.id,
          refreshTokenHash: firstHash,
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
        },
        data: {
          refreshTokenHash: expect.any(String),
          lastUsedAt: expect.any(Date),
        },
      });

      // Reusing the old token must fail: stored hash no longer matches.
      await expect(service.rotateSession(token)).rejects.toThrow(
        'Invalid session',
      );
    });

    it('rejects rotation when the hash no longer matches (replayed token)', async () => {
      const session = mockSession();
      const rotatedSession = {
        ...session,
        refreshTokenHash: createHash('sha256')
          .update('different-secret')
          .digest('hex'),
      };
      prisma.userSession.findUnique.mockResolvedValue(rotatedSession as never);

      await expect(
        service.rotateSession(`${session.id}.${session._secret}`),
      ).rejects.toThrow('Invalid session');
    });
  });

  describe('revokeSession', () => {
    it('prevents one user from revoking another user\u2019s session', async () => {
      const session = mockSession();
      session.userId = 'owner-user';
      prisma.userSession.findUnique.mockResolvedValue(session as never);
      prisma.userSession.updateMany.mockResolvedValue({ count: 0 });

      await service.revokeSession(session.id, 'attacker-user');

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: {
          id: session.id,
          userId: 'attacker-user',
          revokedAt: null,
        },
        data: { revokedAt: expect.any(Date) },
      });
      expect(prisma.userSession.updateMany).toHaveBeenCalledTimes(1);
    });

    it('revokes the session when the caller owns it', async () => {
      const session = mockSession();
      session.userId = 'owner-user';
      prisma.userSession.findUnique.mockResolvedValue(session as never);
      prisma.userSession.updateMany.mockResolvedValue({ count: 1 });

      await service.revokeSession(session.id, 'owner-user');

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: {
          id: session.id,
          userId: 'owner-user',
          revokedAt: null,
        },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe('revokeAllSessions', () => {
    it('revokes all active sessions for a user', async () => {
      prisma.userSession.updateMany.mockResolvedValue({ count: 3 });

      await service.revokeAllSessions('user-1');

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });
});