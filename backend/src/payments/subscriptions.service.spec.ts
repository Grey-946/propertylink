jest.mock('@nestjs/common', () => {
  class HttpException extends Error {
    constructor(
      readonly response: string | Record<string, unknown>,
      readonly status: number,
    ) {
      super(
        typeof response === 'string'
          ? response
          : String(response?.message ?? 'Http Exception'),
      );
    }
    getStatus() {
      return this.status;
    }
    getResponse() {
      return this.response;
    }
  }

  class ForbiddenException extends HttpException {
    constructor(response: string | Record<string, unknown> = 'Forbidden') {
      super(response, 403);
    }
  }

  return {
    HttpException,
    ForbiddenException,
    Injectable:
      () =>
      (target: unknown) =>
        target,
  };
});

import { ForbiddenException } from '@nestjs/common';
import { Plan } from '@prisma/client';
import { SubscriptionsService } from './subscriptions.service';

function buildService(prismaMock: Record<string, unknown>) {
  return new SubscriptionsService(prismaMock as never);
}

describe('SubscriptionsService', () => {
  it('returns the current active plan', async () => {
    const service = buildService({
      subscription: {
        findMany: jest.fn().mockResolvedValue([
          {
            plan: Plan.GOLD,
            active: true,
            expiresAt: new Date(Date.now() + 86_400_000),
          },
        ]),
      },
    });

    await expect(service.getCurrentPlan('user-1')).resolves.toBe(Plan.GOLD);
  });

  it('falls back to FREE when every subscription is expired', async () => {
    const service = buildService({
      subscription: {
        findMany: jest.fn().mockResolvedValue([
          {
            plan: Plan.PLATINUM,
            active: true,
            expiresAt: new Date(Date.now() - 1000),
          },
        ]),
      },
    });

    await expect(service.getCurrentPlan('user-1')).resolves.toBe(Plan.FREE);
  });

  it('blocks listing creation at the FREE limit of 5', async () => {
    const service = buildService({
      subscription: { findMany: jest.fn().mockResolvedValue([]) },
      property: { count: jest.fn().mockResolvedValue(5) },
    });

    await expect(service.assertCanCreateListing('user-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('allows unlimited listings on PLATINUM', async () => {
    const service = buildService({
      subscription: {
        findMany: jest.fn().mockResolvedValue([
          { plan: Plan.PLATINUM, active: true, expiresAt: null },
        ]),
      },
      property: { count: jest.fn().mockResolvedValue(999) },
    });

    await expect(
      service.assertCanCreateListing('user-1'),
    ).resolves.toBeUndefined();
  });
});
