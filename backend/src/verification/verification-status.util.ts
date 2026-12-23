import { IdentityCheckStatus, VerificationStatus } from '@prisma/client';

export interface VerifiableIdentity {
  status: VerificationStatus;
  nidaStatus: IdentityCheckStatus;
  licenseStatus: IdentityCheckStatus;
  nidaVerifiedAt: Date | null;
  licenseVerifiedAt: Date | null;
  reviewedAt: Date | null;
}

/**
 * An agent is only "currently verified" when the verification is APPROVED,
 * both identity checks (NIDA + license) are VERIFIED, and neither check has
 * aged past the trust expiry window. Revocation sets status to REVOKED, which
 * fails this check immediately.
 */
export function isCurrentlyVerified(
  v: VerifiableIdentity,
  now: Date,
  expiryDays: number,
): boolean {
  if (v.status !== VerificationStatus.APPROVED) {
    return false;
  }
  if (v.nidaStatus !== IdentityCheckStatus.VERIFIED) {
    return false;
  }
  if (v.licenseStatus !== IdentityCheckStatus.VERIFIED) {
    return false;
  }

  const cutoff = new Date(
    now.getTime() - expiryDays * 24 * 60 * 60 * 1000,
  );

  // Fall back to reviewedAt when a per-check timestamp was not recorded
  // (legacy rows) so existing approvals remain valid for the window.
  const nidaDate = v.nidaVerifiedAt ?? v.reviewedAt;
  const licenseDate = v.licenseVerifiedAt ?? v.reviewedAt;

  if (nidaDate === null || licenseDate === null) {
    // Cannot prove within-window without any anchor; treat as expired to be
    // safe. Backfill populates these on approval for new records.
    return false;
  }

  return nidaDate >= cutoff && licenseDate >= cutoff;
}