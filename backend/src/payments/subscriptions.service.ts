import { ForbiddenException, Injectable } from '@nestjs/common';
import { Plan, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  isSubscriptionCurrentlyActive,
  planListingLimit,
  subscriptionExpiry,
} from './plans.constants';

type DbClient = PrismaService | Prisma.TransactionClient;

@Injectable()
export class SubscriptionsService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrentSubscription(userId: string) {
    const candidates = await this.prisma.subscription.findMany({
      where: { userId, active: true },
      orderBy: { createdAt: 'desc' },
    });
    return candidates.find((s) => isSubscriptionCurrentlyActive(s)) ?? null;
  }

  async getCurrentPlan(userId: string): Promise<Plan> {
    const subscription = await this.getCurrentSubscription(userId);
    return subscription?.plan ?? Plan.FREE;
  }

  async countListings(userId: string): Promise<number> {
    return this.prisma.property.count({
      where: { ownerId: userId, status: { not: 'ARCHIVED' } },
    });
  }

  async getMySubscription(userId: string) {
    const [subscription, listingsUsed] = await Promise.all([
      this.getCurrentSubscription(userId),
      this.countListings(userId),
    ]);

    const plan = subscription?.plan ?? Plan.FREE;
    const listingLimit = planListingLimit(plan);

    return {
      subscription,
      plan,
      listingLimit,
      listingsUsed,
      listingsRemaining:
        listingLimit === null ? null : Math.max(0, listingLimit - listingsUsed),
    };
  }

  async assertCanCreateListing(userId: string): Promise<void> {
    const plan = await this.getCurrentPlan(userId);
    const limit = planListingLimit(plan);
    if (limit === null) {
      return;
    }

    const used = await this.countListings(userId);
    if (used >= limit) {
      throw new ForbiddenException(
        `Listing limit reached for the ${plan} plan (${limit}). Upgrade your subscription to add more listings.`,
      );
    }
  }

  async activateSubscription(
    userId: string,
    plan: Plan,
    paymentId?: string,
    client: DbClient = this.prisma,
  ) {
    const startsAt = new Date();

    await client.subscription.updateMany({
      where: { userId, active: true },
      data: { active: false },
    });

    const subscription = await client.subscription.create({
      data: {
        userId,
        plan,
        startsAt,
        expiresAt: subscriptionExpiry(plan, startsAt),
        active: true,
      },
    });

    if (paymentId) {
      await client.payment.update({
        where: { id: paymentId },
        data: { subscriptionId: subscription.id },
      });
    }

    return subscription;
  }

  async ensureFreeSubscription(userId: string): Promise<void> {
    const existing = await this.prisma.subscription.findFirst({
      where: { userId },
    });
    if (!existing) {
      await this.prisma.subscription.create({
        data: { userId, plan: Plan.FREE, active: true, expiresAt: null },
      });
    }
  }
}
