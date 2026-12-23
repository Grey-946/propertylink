import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  IdentityCheckStatus,
  PropertyStatus,
  Role,
  VerificationStatus,
} from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { TrustService } from '../verification/trust.service';

@Injectable()
export class PublicAgentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly trust: TrustService,
  ) {}

  async findAll() {
    const verifications = await this.prisma.verification.findMany({
      where: {
        status: VerificationStatus.APPROVED,
        nidaStatus: IdentityCheckStatus.VERIFIED,
        licenseStatus: IdentityCheckStatus.VERIFIED,
        user: {
          role: Role.AGENT,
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
        user: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },

      take: 100,

      orderBy: {
        submittedAt: 'desc',
      },

      // userId is @unique on Verification, but distinct() provides
      // defense-in-depth so a single agent can never appear twice
      // in the public verified-agents listing.
      distinct: ['userId'],
    });

    const now = new Date();

    return verifications
      .filter((v) =>
        this.trust.isCurrentlyTrusted(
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
      )
      .map((verification) => ({
        id: verification.user.id,
        fullName: verification.user.fullName,
        verified: true,
        verificationLabel: 'PropertyLink Verified Agent',
        verifiedAt: verification.reviewedAt,
      }));
  }

  async findOne(id: string) {
    const verification = await this.prisma.verification.findFirst({
      where: {
        userId: id,
        status: VerificationStatus.APPROVED,
        nidaStatus: IdentityCheckStatus.VERIFIED,
        licenseStatus: IdentityCheckStatus.VERIFIED,
        user: {
          role: Role.AGENT,
          accountStatus: 'ACTIVE',
        },
      },

      select: {
        status: true,
        nidaStatus: true,
        licenseStatus: true,
        nidaVerifiedAt: true,
        licenseVerifiedAt: true,
        reviewedAt: true,
        user: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });

    if (!verification) {
      throw new NotFoundException('Verified agent profile not found');
    }

    if (
      !this.trust.isCurrentlyTrusted(
        {
          status: verification.status,
          nidaStatus: verification.nidaStatus,
          licenseStatus: verification.licenseStatus,
          nidaVerifiedAt: verification.nidaVerifiedAt,
          licenseVerifiedAt: verification.licenseVerifiedAt,
          reviewedAt: verification.reviewedAt,
        },
      )
    ) {
      // Revoked or identity-check expired: treat as not currently verified.
      throw new NotFoundException('Verified agent profile not found');
    }

    return {
      id: verification.user.id,
      fullName: verification.user.fullName,
      verified: true,
      verificationLabel: 'PropertyLink Verified Agent',
      verifiedAt: verification.reviewedAt,
    };
  }

  async findAgentProperties(agentId: string) {
    const properties = await this.prisma.property.findMany({
      where: {
        ownerId: agentId,
        status: PropertyStatus.APPROVED,
        soldAt: null,
      },
      select: {
        id: true,
        title: true,
        price: true,
        region: true,
        district: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 20,
    });

    return properties.map((property) => ({
      id: property.id,
      title: property.title,
      price: property.price.toString(),
      location: `${property.district}, ${property.region}`,
      agentId,
    }));
  }
}