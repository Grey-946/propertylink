import { IdentityCheckStatus, VerificationStatus } from '@prisma/client';

import {
  isCurrentlyVerified,
  VerifiableIdentity,
} from './verification-status.util';

const NOW = new Date('2026-12-22T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function base(overrides: Partial<VerifiableIdentity> = {}): VerifiableIdentity {
  return {
    status: VerificationStatus.APPROVED,
    nidaStatus: IdentityCheckStatus.VERIFIED,
    licenseStatus: IdentityCheckStatus.VERIFIED,
    nidaVerifiedAt: NOW,
    licenseVerifiedAt: NOW,
    reviewedAt: NOW,
    ...overrides,
  };
}

describe('isCurrentlyVerified', () => {
  it('returns true for a fresh approved verification with both checks verified', () => {
    expect(isCurrentlyVerified(base(), NOW, 365)).toBe(true);
  });

  it('returns false when status is not APPROVED (e.g. REVOKED/REJECTED)', () => {
    expect(
      isCurrentlyVerified(
        base({ status: VerificationStatus.REVOKED }),
        NOW,
        365,
      ),
    ).toBe(false);
    expect(
      isCurrentlyVerified(
        base({ status: VerificationStatus.REJECTED }),
        NOW,
        365,
      ),
    ).toBe(false);
  });

  it('returns false when either identity check is not VERIFIED', () => {
    expect(
      isCurrentlyVerified(
        base({ nidaStatus: IdentityCheckStatus.FAILED }),
        NOW,
        365,
      ),
    ).toBe(false);
    expect(
      isCurrentlyVerified(
        base({ licenseStatus: IdentityCheckStatus.NOT_CHECKED }),
        NOW,
        365,
      ),
    ).toBe(false);
  });

  it('returns false when the NIDA check expired beyond the window', () => {
    expect(
      isCurrentlyVerified(
        base({ nidaVerifiedAt: new Date(NOW.getTime() - 400 * DAY) }),
        NOW,
        365,
      ),
    ).toBe(false);
  });

  it('returns false when the license check expired beyond the window', () => {
    expect(
      isCurrentlyVerified(
        base({ licenseVerifiedAt: new Date(NOW.getTime() - 400 * DAY) }),
        NOW,
        365,
      ),
    ).toBe(false);
  });

  it('returns true when checks are within the window (boundary inclusive)', () => {
    expect(
      isCurrentlyVerified(
        base({
          nidaVerifiedAt: new Date(NOW.getTime() - 364 * DAY),
          licenseVerifiedAt: new Date(NOW.getTime() - 364 * DAY),
        }),
        NOW,
        365,
      ),
    ).toBe(true);
  });

  it('falls back to reviewedAt when a per-check timestamp is null (legacy)', () => {
    expect(
      isCurrentlyVerified(
        base({
          nidaVerifiedAt: null,
          licenseVerifiedAt: null,
          reviewedAt: new Date(NOW.getTime() - 10 * DAY),
        }),
        NOW,
        365,
      ),
    ).toBe(true);
  });

  it('returns false when no anchor date exists at all', () => {
    expect(
      isCurrentlyVerified(
        base({
          nidaVerifiedAt: null,
          licenseVerifiedAt: null,
          reviewedAt: null,
        }),
        NOW,
        365,
      ),
    ).toBe(false);
  });

  it('honours a custom expiry window', () => {
    expect(
      isCurrentlyVerified(
        base({
          nidaVerifiedAt: new Date(NOW.getTime() - 100 * DAY),
          licenseVerifiedAt: new Date(NOW.getTime() - 100 * DAY),
        }),
        NOW,
        90,
      ),
    ).toBe(false);
  });
});