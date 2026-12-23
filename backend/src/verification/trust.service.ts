import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../prisma/prisma.service';
import { isCurrentlyVerified, VerifiableIdentity } from './verification-status.util';

export interface TrustedVerification {
  id: string;
  userId: string;
  verified: boolean;
  verifiedAt: Date | null;
}

@Injectable()
export class TrustService {
  private readonly expiryDays: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const configured = Number(config.get('IDENTITY_CHECK_EXPIRY_DAYS', '365'));
    this.expiryDays =
      Number.isFinite(configured) && configured > 0 ? configured : 365;
  }

  private isIdentityCurrentlyVerified(
    v: VerifiableIdentity,
    now: Date,
  ): boolean {
    return isCurrentlyVerified(v, now, this.expiryDays);
  }

  /** Public predicate so every consumer applies the same rule. */
  isCurrentlyTrusted(v: VerifiableIdentity, now: Date = new Date()): boolean {
    return this.isIdentityCurrentlyVerified(v, now);
  }

  /** Trust expiry window in days (default 365). */
  get expiryWindowDays(): number {
    return this.expiryDays;
  }

  private toTrusted(
    v: {
      id: string;
      userId: string;
      status: VerifiableIdentity['status'];
      nidaStatus: VerifiableIdentity['nidaStatus'];
      licenseStatus: VerifiableIdentity['licenseStatus'];
      nidaVerifiedAt: Date | null;
      licenseVerifiedAt: Date | null;
      reviewedAt: Date | null;
    },
    now: Date,
  ): TrustedVerification {
    return {
      id: v.id,
      userId: v.userId,
      verified: this.isIdentityCurrentlyVerified(
        {
          status: v.status,
          nidaStatus: v.nidaStatus,
          licenseStatus: v.licenseStatus,
          nidaVerifiedAt: v.nidaVerifiedAt,
          licenseVerifiedAt: v.licenseVerifiedAt,
          reviewedAt: v.reviewedAt,
        },
        now,
      ),
      verifiedAt: v.reviewedAt,
    };
  }

  /**
   * Returns a trusted-verification view for a single user, or null when the
   * user has no verification or is not currently trusted (revoked/expired/
   * unapproved).
   */
  async getTrustedByUser(userId: string): Promise<TrustedVerification | null> {
    const verification = await this.prisma.verification.findUnique({
      where: { userId },
      select: {
        id: true,
        userId: true,
        status: true,
        nidaStatus: true,
        licenseStatus: true,
        nidaVerifiedAt: true,
        licenseVerifiedAt: true,
        reviewedAt: true,
      },
    });

    if (!verification) {
      return null;
    }

    return this.toTrusted(verification, new Date());
  }

  /**
   * Returns trusted verifications for every user that currently satisfies the
   * trust rule. Filtered in memory so the revocation + expiry rule lives in one
   * place (the DB still pre-filters to APPROVED + both checks VERIFIED).
   */
  async getTrustedList(): Promise<TrustedVerification[]> {
    const verifications = await this.prisma.verification.findMany({
      where: {
        status: 'APPROVED',
        nidaStatus: 'VERIFIED',
        licenseStatus: 'VERIFIED',
        user: {
          role: 'AGENT',
          accountStatus: 'ACTIVE',
        },
      },
      select: {
        id: true,
        userId: true,
        status: true,
        nidaStatus: true,
        licenseStatus: true,
        nidaVerifiedAt: true,
        licenseVerifiedAt: true,
        reviewedAt: true,
      },
    });

    const now = new Date();
    return verifications
      .map((v) => this.toTrusted(v, now))
      .filter((t) => t.verified);
  }
}