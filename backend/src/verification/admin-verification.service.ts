import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { IdentityCheckStatus, Role, VerificationStatus } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

import { UpdateCheckIdentityDto } from './dto/update-check-identity.dto';

@Injectable()
export class AdminVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(status?: VerificationStatus) {
    // Defensive guard: an unvalidated query enum would otherwise surface as a
    // Prisma error (500). A dedicated query DTO with pagination is deferred.
    if (status && !Object.values(VerificationStatus).includes(status)) {
      throw new BadRequestException(
        `status must be one of: ${Object.values(VerificationStatus).join(', ')}`,
      );
    }

    return this.prisma.verification.findMany({
      where: status ? { status } : {},

      select: {
        id: true,
        status: true,
        nidaStatus: true,
        licenseStatus: true,
        submittedAt: true,
        reviewedAt: true,

        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
          },
        },
      },

      orderBy: {
        submittedAt: 'desc',
      },

      take: 50,
    });
  }

  async findOne(id: string) {
    const verification =
      await this.prisma.verification.findUnique({
        where: { id },

        select: {
          id: true,
          status: true,
          nidaStatus: true,
          licenseStatus: true,
          submittedAt: true,
          reviewedAt: true,
          reviewedById: true,
          rejectionReason: true,

          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              role: true,
            },
          },

          documents: {
            select: {
              id: true,
              documentType: true,
              uploadedAt: true,
            },
          },

          history: {
            select: {
              id: true,
              previousStatus: true,
              newStatus: true,
              performedById: true,
              reason: true,
              createdAt: true,
            },

            orderBy: {
              createdAt: 'desc',
            },
          },
        },
      });

    if (!verification) {
      throw new NotFoundException(
        'Verification application not found',
      );
    }

    return verification;
  }

  async changeStatus(
    id: string,
    adminId: string,
    newStatus: VerificationStatus,
    reason?: string,
  ) {
    const { result, auditMeta } = await this.prisma.$transaction(async (tx) => {
      const verification = await tx.verification.findUnique({
        where: { id },

        include: {
          user: {
            select: {
              role: true,
              accountStatus: true,
            },
          },

          documents: {
            select: {
              documentType: true,
            },
          },
        },
      });

      if (!verification) {
        throw new NotFoundException(
          'Verification application not found',
        );
      }

      if (
        verification.user.role !== Role.AGENT ||
        verification.user.accountStatus !== 'ACTIVE'
      ) {
        throw new BadRequestException(
          'Agent account is not eligible',
        );
      }

      const currentStatus = verification.status;

      const allowedTransitions: Record<
        VerificationStatus,
        VerificationStatus[]
      > = {
        NOT_SUBMITTED: ['UNDER_REVIEW'],

        PENDING: [
          'UNDER_REVIEW',
          'REJECTED',
          'RESUBMISSION_REQUIRED',
        ],

        UNDER_REVIEW: [
          'APPROVED',
          'REJECTED',
          'RESUBMISSION_REQUIRED',
        ],

        REQUEST_CHANGES: [
          'UNDER_REVIEW',
          'APPROVED',
          'REJECTED',
          'RESUBMISSION_REQUIRED',
        ],

        APPROVED: ['REVOKED'],

        REVOKED: [],

        REJECTED: [],

        RESUBMISSION_REQUIRED: [],
      };

      if (
        !allowedTransitions[currentStatus].includes(
          newStatus,
        )
      ) {
        throw new ConflictException(
          'Invalid verification status transition',
        );
      }

      if (newStatus === VerificationStatus.APPROVED) {
        const documentTypes = new Set(
          verification.documents.map(
            (document) => document.documentType,
          ),
        );

        const requiredDocuments = [
          'NIDA',
          'DRIVING_LICENSE',
        ];

        const documentsComplete =
          requiredDocuments.every(
            (type) => documentTypes.has(type as never),
          );

        if (!documentsComplete) {
          throw new BadRequestException(
            'Required documents are missing',
          );
        }

        if (
          verification.nidaStatus !== 'VERIFIED' ||
          verification.licenseStatus !== 'VERIFIED'
        ) {
          throw new BadRequestException(
            'Required identity checks are incomplete',
          );
        }
      }

      const updated = await tx.verification.updateMany({
        where: {
          id,
          status: currentStatus,
        },

        data: {
          status: newStatus,
          reviewedById: adminId,
          reviewedAt: new Date(),

          // Revocation: mark when/why/who revoked and un-verify the user.
          revokedAt: newStatus === VerificationStatus.REVOKED ? new Date() : null,
          revokedById:
            newStatus === VerificationStatus.REVOKED ? adminId : null,
          revokedReason:
            newStatus === VerificationStatus.REVOKED
              ? (reason ?? null)
              : null,

          rejectionReason:
            newStatus === 'REJECTED' ||
            newStatus === 'RESUBMISSION_REQUIRED'
              ? reason
              : null,
        },
      });

      if (newStatus === VerificationStatus.REVOKED) {
        await tx.user.update({
          where: { id: verification.userId },
          data: { isVerified: false },
        });
      }

      if (updated.count !== 1) {
        throw new ConflictException(
          'Verification was changed by another reviewer',
        );
      }

      await tx.verificationHistory.create({
        data: {
          verificationId: id,
          previousStatus: currentStatus,
          newStatus,
          performedById: adminId,
          reason,

          // Required by the VerificationHistory schema. This transition does
          // not alter the individual checks, so snapshot their current values.
          previousNidaCheckStatus: verification.nidaCheckStatus,
          newNidaCheckStatus: verification.nidaCheckStatus,
          previousLicenseCheckStatus: verification.licenseCheckStatus,
          newLicenseCheckStatus: verification.licenseCheckStatus,
          previousLegalCheckStatus: verification.legalCheckStatus,
          newLegalCheckStatus: verification.legalCheckStatus,
        },
      });

      return {
        result: {
          id,
          status: newStatus,
          message: 'Verification status updated',
        },
        auditMeta: {
          previousStatus: currentStatus,
          targetUserId: verification.userId,
          reason,
        },
      };
    });

    await this.audit.log(adminId, `VERIFICATION_${newStatus}`, 'Verification', id, {
      ...auditMeta,
      newStatus,
    });

    return result;
  }

  /**
   * Revoke an approved verification. Sets status REVOKED, records who/when/why,
   * and clears the user's verified flag so the public badge immediately drops.
   */
  async revoke(
    id: string,
    adminId: string,
    reason?: string,
  ) {
    return this.changeStatus(
      id,
      adminId,
      VerificationStatus.REVOKED,
      reason ?? 'Verification revoked by administrator',
    );
  }

  private static readonly identityToLegacy: Record<
    IdentityCheckStatus,
    VerificationStatus
  > = {
    [IdentityCheckStatus.NOT_CHECKED]: VerificationStatus.NOT_SUBMITTED,
    [IdentityCheckStatus.PENDING]: VerificationStatus.PENDING,
    [IdentityCheckStatus.VERIFIED]: VerificationStatus.APPROVED,
    [IdentityCheckStatus.FAILED]: VerificationStatus.REJECTED,
  };

  async updateCheckStatus(
    id: string,
    adminId: string,
    checkType: 'nida' | 'license',
    dto: UpdateCheckIdentityDto,
  ) {
    const { result, auditMeta } = await this.prisma.$transaction(async (tx) => {
      const verification = await tx.verification.findUnique({
        where: { id },

        select: {
          status: true,
          nidaStatus: true,
          licenseStatus: true,
          nidaCheckStatus: true,
          licenseCheckStatus: true,
          legalCheckStatus: true,
          userId: true,
          user: {
            select: {
              role: true,
              accountStatus: true,
            },
          },
        },
      });

      if (!verification) {
        throw new NotFoundException(
          'Verification application not found',
        );
      }

      if (
        verification.user.role !== Role.AGENT ||
        verification.user.accountStatus !== 'ACTIVE'
      ) {
        throw new BadRequestException(
          'Agent account is not eligible',
        );
      }

      if (checkType !== 'nida' && checkType !== 'license') {
        throw new BadRequestException('Unsupported check type');
      }

      const newCheck = dto.status;
      const legacyStatus =
        AdminVerificationService.identityToLegacy[newCheck];

      const newField =
        checkType === 'nida' ? 'nidaStatus' : 'licenseStatus';
      const legacyField =
        checkType === 'nida' ? 'nidaCheckStatus' : 'licenseCheckStatus';

      const currentNew = verification[newField];

      if (currentNew === newCheck) {
        return {
          result: {
            id,
            status: verification.status,
            checkType,
            checkStatus: newCheck,
            message: 'Identity check already in this state',
          },
          auditMeta: null,
        };
      }

      const updated = await tx.verification.updateMany({
        where: { id, [newField]: currentNew },
        data: {
          [newField]: newCheck,
          [legacyField]: legacyStatus,
          // Record when each identity check was last verified so the trust
          // expiry window can be enforced. Clear the stamp when no longer
          // verified.
          ...(checkType === 'nida'
            ? { nidaVerifiedAt: newCheck === IdentityCheckStatus.VERIFIED ? new Date() : null }
            : { licenseVerifiedAt: newCheck === IdentityCheckStatus.VERIFIED ? new Date() : null }),
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Verification was changed by another reviewer',
        );
      }

      await tx.verificationHistory.create({
        data: {
          verificationId: id,
          previousStatus: verification.status,
          newStatus: verification.status,
          performedById: adminId,
          reason: dto.note ?? null,

          previousNidaCheckStatus: verification.nidaCheckStatus,
          newNidaCheckStatus:
            checkType === 'nida'
              ? legacyStatus
              : verification.nidaCheckStatus,
          previousLicenseCheckStatus: verification.licenseCheckStatus,
          newLicenseCheckStatus:
            checkType === 'license'
              ? legacyStatus
              : verification.licenseCheckStatus,
          previousLegalCheckStatus: verification.legalCheckStatus,
          newLegalCheckStatus: verification.legalCheckStatus,
        },
      });

      return {
        result: {
          id,
          status: verification.status,
          checkType,
          checkStatus: newCheck,
          message: 'Identity check updated',
        },
        auditMeta: {
          previousStatus: verification.status,
          targetUserId: verification.userId,
          checkType,
          status: newCheck,
          note: dto.note ?? null,
        },
      };
    });

    if (auditMeta) {
      await this.audit.log(
        adminId,
        `VERIFICATION_CHECK_${checkType.toUpperCase()}_${dto.status}`,
        'Verification',
        id,
        auditMeta,
      );
    }

    return result;
  }
}