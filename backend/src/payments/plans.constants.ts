import { Plan } from '@prisma/client';

export const PLAN_LISTING_LIMITS: Record<Plan, number | null> = {
  FREE: 5,
  SILVER: 25,
  GOLD: 100,
  PLATINUM: null,
};

export const PLAN_PRICES_TZS: Record<Plan, number> = {
  FREE: 0,
  SILVER: 25000,
  GOLD: 75000,
  PLATINUM: 200000,
};

export const SUBSCRIPTION_PERIOD_DAYS = 30;

export function planListingLimit(plan: Plan): number | null {
  return PLAN_LISTING_LIMITS[plan];
}

export function isSubscriptionCurrentlyActive(
  subscription: { active: boolean; expiresAt: Date | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!subscription?.active) {
    return false;
  }
  return !subscription.expiresAt || subscription.expiresAt.getTime() > now.getTime();
}

export function subscriptionExpiry(
  plan: Plan,
  startsAt: Date,
): Date | null {
  if (plan === Plan.FREE) {
    return null;
  }
  const expires = new Date(startsAt);
  expires.setDate(expires.getDate() + SUBSCRIPTION_PERIOD_DAYS);
  return expires;
}
