import { Plan } from '@prisma/client';
import {
  isSubscriptionCurrentlyActive,
  planListingLimit,
  subscriptionExpiry,
} from './plans.constants';

describe('planListingLimit', () => {
  it('maps each plan to its listing limit', () => {
    expect(planListingLimit(Plan.FREE)).toBe(5);
    expect(planListingLimit(Plan.SILVER)).toBe(25);
    expect(planListingLimit(Plan.GOLD)).toBe(100);
    expect(planListingLimit(Plan.PLATINUM)).toBeNull();
  });
});

describe('subscriptionExpiry', () => {
  it('never expires the FREE plan', () => {
    expect(subscriptionExpiry(Plan.FREE, new Date())).toBeNull();
  });

  it('expires paid plans after 30 days', () => {
    const start = new Date('2026-01-01T00:00:00Z');
    expect(subscriptionExpiry(Plan.SILVER, start)).toEqual(
      new Date('2026-01-31T00:00:00Z'),
    );
  });
});

describe('isSubscriptionCurrentlyActive', () => {
  const now = new Date('2026-06-15T12:00:00Z');

  it('is false without a subscription', () => {
    expect(isSubscriptionCurrentlyActive(null, now)).toBe(false);
  });

  it('is false when deactivated', () => {
    expect(isSubscriptionCurrentlyActive({ active: false, expiresAt: null }, now)).toBe(
      false,
    );
  });

  it('is false when expired', () => {
    expect(
      isSubscriptionCurrentlyActive(
        { active: true, expiresAt: new Date('2026-06-01T00:00:00Z') },
        now,
      ),
    ).toBe(false);
  });

  it('is true for open-ended and future expiries', () => {
    expect(isSubscriptionCurrentlyActive({ active: true, expiresAt: null }, now)).toBe(
      true,
    );
    expect(
      isSubscriptionCurrentlyActive(
        { active: true, expiresAt: new Date('2026-07-01T00:00:00Z') },
        now,
      ),
    ).toBe(true);
  });
});
