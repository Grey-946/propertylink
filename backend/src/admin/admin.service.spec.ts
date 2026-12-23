jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class {
    constructor() {}
  },
}));

jest.mock('@nestjs/common', () => {
  class NotFoundException extends Error {
    constructor(message?: string) {
      super(message);
      this.name = 'NotFoundException';
    }
  }

  const Injectable = () => () => {};

  return {
    NotFoundException,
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

import { AdminService } from './admin.service';

describe('AdminService.suspendUser', () => {
  const prisma = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    userSession: {
      updateMany: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const service = new AdminService(prisma as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => Promise<unknown>) =>
        callback(prisma),
    );
  });

  it('suspends the account, revokes its sessions, and audits the action', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      accountStatus: 'ACTIVE',
    });
    prisma.user.update.mockResolvedValue({ id: 'user-1' });
    prisma.userSession.updateMany.mockResolvedValue({ count: 2 });
    prisma.auditLog.create.mockResolvedValue({ id: 'audit-1' });

    await expect(
      service.suspendUser('user-1', 'admin-1', 'Fraudulent activity'),
    ).resolves.toEqual({
      message: 'Account suspended',
      userId: 'user-1',
    });

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { accountStatus: 'SUSPENDED' },
    });
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'admin-1',
        action: 'ADMIN_USER_SUSPENDED',
        entity: 'User',
        entityId: 'user-1',
        metadata: {
          reason: 'Fraudulent activity',
          previousStatus: 'ACTIVE',
          suspendedAt: expect.any(String),
        },
      },
    });
  });

  it('does not suspend an unknown user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.suspendUser('missing', 'admin-1', 'Reason here'),
    ).rejects.toThrow('User not found');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});