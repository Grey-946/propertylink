jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class {
    constructor() {}
  },
}));

jest.mock('../sessions/sessions.service', () => ({
  SessionsService: class {
    constructor() {}
  },
}));

jest.mock('../mail/mail.service', () => ({
  MailService: class {
    constructor() {}
  },
}));

jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class {
    constructor() {}
  },
}));

jest.mock('../audit/audit.service', () => ({
  AuditService: class {
    constructor() {}
  },
}));

jest.mock('../payments/subscriptions.service', () => ({
  SubscriptionsService: class {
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
  class BadRequestException extends Error {
    constructor(message?: string) {
      super(message);
      this.name = 'BadRequestException';
    }
  }
  const Injectable = () => () => {};
  return {
    UnauthorizedException,
    BadRequestException,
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

jest.mock('@nestjs/config', () => ({
  ConfigService: class {
    getOrThrow() {
      return 'unit-test-secret-that-is-long-enough-for-jwt-signing';
    }
    get() {
      return undefined;
    }
  },
}));

jest.mock('@nestjs/jwt', () => ({
  JwtService: class {
    signAsync() {
      return Promise.resolve('fake-jwt');
    }
  },
}));

import * as bcrypt from 'bcrypt';

import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from '../sessions/sessions.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthService } from './auth.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-password'),
  compare: jest.fn().mockResolvedValue(true),
}));

describe('AuthService.resetPassword', () => {
  const prisma = {
    user: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };

  const sessionsService = {
    revokeAllSessions: jest.fn(),
  };

  const audit = {
    log: jest.fn(),
  };

  const notifications = {
    notify: jest.fn(),
  };

  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(
      prisma as never,
      {} as never,
      {} as never,
      sessionsService as never,
      {} as never,
      notifications as never,
      audit as never,
      {} as never,
    );
  });

  it('revokes all sessions after a successful password reset', async () => {
    const userId = 'user-1';
    const token = 'reset-token-123';
    const now = Date.now();

    prisma.user.findFirst.mockResolvedValue({
      id: userId,
      passwordResetToken: token,
      passwordResetExpires: new Date(now + 30 * 60 * 1000),
    } as never);
    sessionsService.revokeAllSessions.mockResolvedValue({ count: 3 });
    audit.log.mockResolvedValue({});
    notifications.notify.mockResolvedValue({});

    await expect(
      service.resetPassword(token, 'NewPassword123'),
    ).resolves.toEqual({ message: 'Password reset successful' });

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: {
        password: 'hashed-password',
        passwordResetToken: null,
        passwordResetExpires: null,
      },
    });
    expect(sessionsService.revokeAllSessions).toHaveBeenCalledWith(userId);
    expect(audit.log).toHaveBeenCalledWith(
      userId,
      'PASSWORD_RESET',
      'User',
      userId,
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      userId,
      'Password changed',
      expect.any(String),
    );
  });

  it('rejects an invalid or expired reset token', async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(
      service.resetPassword('bad-token', 'NewPassword123'),
    ).rejects.toThrow('Invalid or expired token');
    expect(sessionsService.revokeAllSessions).not.toHaveBeenCalled();
  });

  it('rejects an expired reset token', async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
      passwordResetToken: 'token',
      passwordResetExpires: new Date(Date.now() - 1000),
    } as never);

    await expect(
      service.resetPassword('token', 'NewPassword123'),
    ).rejects.toThrow('Invalid or expired token');
    expect(sessionsService.revokeAllSessions).not.toHaveBeenCalled();
  });
});