/// <reference types="multer" />

import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVerificationDto } from './dto/create-verification.dto';
import { UpdateVerificationStatusDto } from './dto/update-verification-status.dto';
import { UpdateCheckStatusDto } from './dto/update-check-status.dto';
import {
  VerificationStatus,
  IdentityCheckStatus,
  Role,
  VerificationDocumentType,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { NidaService } from '../nida/nida.service';

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join, sep } from 'node:path';

const verificationInclude = {
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      isVerified: true,
    },
  },
};

function computeOverallStatus(
  nida: VerificationStatus,
  license: VerificationStatus,
  legal: VerificationStatus,
): VerificationStatus {
  const statuses = [nida, license, legal];

  if (
    statuses.every((s) => s === VerificationStatus.NOT_SUBMITTED)
  ) {
    return VerificationStatus.NOT_SUBMITTED;
  }

  if (
    statuses.some(
      (s) =>
        s === VerificationStatus.REJECTED ||
        s === VerificationStatus.RESUBMISSION_REQUIRED,
    )
  ) {
    return VerificationStatus.RESUBMISSION_REQUIRED;
  }

  if (
    statuses.some(
      (s) =>
        s === VerificationStatus.PENDING ||
        s === VerificationStatus.UNDER_REVIEW,
    )
  ) {
    return VerificationStatus.UNDER_REVIEW;
  }

  if (statuses.every((s) => s === VerificationStatus.APPROVED)) {
    return VerificationStatus.APPROVED;
  }

  return VerificationStatus.PENDING;
}

@Injectable()
export class VerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly nida: NidaService,
  ) {}

  private async requireAgent(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        accountStatus: true,
        emailVerified: true,
      },
    });

    if (
      !user ||
      user.role !== Role.AGENT ||
      user.accountStatus !== 'ACTIVE' ||
      !user.emailVerified
    ) {
      throw new ForbiddenException('Active agent account required');
    }
  }

  async submit(userId: string) {
    await this.requireAgent(userId);

    const existing = await this.prisma.verification.findUnique({
      where: { userId },
    });

    if (existing) {
      throw new ConflictException(
        'Verification application already exists',
      );
    }

    const verification = await this.prisma.verification.create({
      data: {
        userId,
        status: VerificationStatus.PENDING,
        nidaStatus: IdentityCheckStatus.NOT_CHECKED,
        licenseStatus: IdentityCheckStatus.NOT_CHECKED,
        nidaCheckStatus: VerificationStatus.NOT_SUBMITTED,
        licenseCheckStatus: VerificationStatus.NOT_SUBMITTED,
        legalCheckStatus: VerificationStatus.NOT_SUBMITTED,

        history: {
          create: {
            previousStatus: null,
            newStatus: VerificationStatus.PENDING,
            previousNidaCheckStatus: null,
            newNidaCheckStatus: VerificationStatus.NOT_SUBMITTED,
            previousLicenseCheckStatus: null,
            newLicenseCheckStatus: VerificationStatus.NOT_SUBMITTED,
            previousLegalCheckStatus: null,
            newLegalCheckStatus: VerificationStatus.NOT_SUBMITTED,
            performedById: userId,
            reason: 'Application submitted',
          },
        },
      },

      select: {
        id: true,
        status: true,
        submittedAt: true,
      },
    });

    await this.audit.log(userId, 'VERIFICATION_SUBMITTED', 'Verification', verification.id, {
      status: verification.status,
    });

    return verification;
  }

  async create(
    dto: CreateVerificationDto,
    userId: string,
  ) {
    const hasAnyField =
      dto.nidaNumber ||
      dto.drivingLicense ||
      dto.nidaDocument ||
      dto.licenseDocument ||
      dto.profilePhoto ||
      dto.selfieVerification;

    if (!hasAnyField) {
      throw new BadRequestException(
        'Provide at least one verification detail or document',
      );
    }

    const existing = await this.prisma.verification.findUnique({
      where: { userId },
    });

    const previousStatus = existing?.status ?? VerificationStatus.NOT_SUBMITTED;
    const previousNida =
      existing?.nidaCheckStatus ?? VerificationStatus.NOT_SUBMITTED;
    const previousLicense =
      existing?.licenseCheckStatus ?? VerificationStatus.NOT_SUBMITTED;
    const previousLegal =
      existing?.legalCheckStatus ?? VerificationStatus.NOT_SUBMITTED;

    const submitted = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { isVerified: false },
      });

      const verification = await tx.verification.upsert({
        where: { userId },
        create: {
          ...dto,
          status: VerificationStatus.PENDING,
          nidaCheckStatus: VerificationStatus.PENDING,
          licenseCheckStatus: VerificationStatus.PENDING,
          legalCheckStatus: VerificationStatus.PENDING,
          userId,
        },
        update: {
          ...dto,
          status: VerificationStatus.PENDING,
          nidaCheckStatus: VerificationStatus.PENDING,
          licenseCheckStatus: VerificationStatus.PENDING,
          legalCheckStatus: VerificationStatus.PENDING,
          adminNote: null,
        },
        include: verificationInclude,
      });

      // Trusted NIDA integration: auto-verify NIDA number when provided.
      // If the NIDA service is unavailable, the check stays PENDING for manual review.
      if (dto.nidaNumber) {
        const nidaResult = await this.nida.recordNidaVerification(
          userId,
          dto.nidaNumber,
          (
            await tx.user.findUnique({
              where: { id: userId },
              select: { fullName: true },
            })
          )?.fullName ?? '',
          dto.drivingLicense,
        );

        await tx.verification.update({
          where: { id: verification.id },
          data: {
            nidaStatus: nidaResult.status,
            nidaCheckStatus: nidaResult.checkStatus,
          },
        });
      }

      await tx.verificationHistory.create({
        data: {
          verificationId: verification.id,
          previousStatus,
          newStatus: VerificationStatus.PENDING,
          previousNidaCheckStatus: previousNida,
          newNidaCheckStatus: VerificationStatus.PENDING,
          previousLicenseCheckStatus: previousLicense,
          newLicenseCheckStatus: VerificationStatus.PENDING,
          previousLegalCheckStatus: previousLegal,
          newLegalCheckStatus: VerificationStatus.PENDING,
          changedBy: userId,
          note: 'Verification submitted',
        },
      });

      return verification;
    });

    await this.audit.log(userId, 'VERIFICATION_SUBMITTED', 'Verification', submitted.id, {
      status: submitted.status,
    });

    return submitted;
  }

  async findMine(userId: string) {
    const verification = await this.prisma.verification.findUnique({
      where: { userId },
      include: verificationInclude,
    });

    if (!verification) {
      throw new NotFoundException('No verification submitted yet');
    }

    return verification;
  }

  async getStatus(userId: string) {
    const verification = await this.prisma.verification.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        submittedAt: true,
        updatedAt: true,
        adminNote: true,
        nidaCheckStatus: true,
        licenseCheckStatus: true,
        legalCheckStatus: true,
        documents: {
          orderBy: { uploadedAt: 'desc' },
          select: {
            id: true,
            documentType: true,
            uploadedAt: true,
          },
        },
        history: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            previousStatus: true,
            newStatus: true,
            performedById: true,
            note: true,
            createdAt: true,
          },
        },
      },
    });

    if (!verification) {
      throw new NotFoundException('No verification submitted yet');
    }

    return verification;
  }

  async findAll(status?: VerificationStatus) {
    if (status && !Object.values(VerificationStatus).includes(status)) {
      throw new BadRequestException(
        `status must be one of: ${Object.values(VerificationStatus).join(', ')}`,
      );
    }

    return this.prisma.verification.findMany({
      where: status ? { status } : undefined,
      include: verificationInclude,
      orderBy: { id: 'desc' },
    });
  }

  async findApprovedAgents() {
    return this.prisma.verification.findMany({
      where: {
        status: VerificationStatus.APPROVED,
        user: {
          role: Role.AGENT,
        },
      },
      select: {
        id: true,
        profilePhoto: true,
        user: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            isVerified: true,
          },
        },
      },
      orderBy: {
        id: 'desc',
      },
    });
  }

  async findOne(id: string, actorId?: string, actorRole?: Role) {
    const verification = await this.prisma.verification.findUnique({
      where: { id },
      include: verificationInclude,
    });

    if (!verification) {
      throw new NotFoundException('Verification not found');
    }

    // Document access: only the owner or admins can see full document URLs
    if (
      actorId &&
      actorRole !== Role.ADMIN &&
      verification.userId !== actorId
    ) {
      return {
        id: verification.id,
        status: verification.status,
        nidaCheckStatus: verification.nidaCheckStatus,
        licenseCheckStatus: verification.licenseCheckStatus,
        legalCheckStatus: verification.legalCheckStatus,
        adminNote: verification.adminNote,
        userId: verification.userId,
        user: verification.user,
        // Document URLs are withheld for non-owners/non-admins
      };
    }

    return verification;
  }

  async findHistory(verificationId: string) {
    return this.prisma.verificationHistory.findMany({
      where: { verificationId },
      include: {
        performedBy: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateStatus(
    id: string,
    dto: UpdateVerificationStatusDto,
    actorId?: string,
  ) {
    const verification = await this.prisma.verification.findUnique({
      where: { id },
      include: verificationInclude,
    });

    if (!verification) {
      throw new NotFoundException('Verification not found');
    }

    const previousStatus = verification.status;
    const previousNida = verification.nidaCheckStatus;
    const previousLicense = verification.licenseCheckStatus;
    const previousLegal = verification.legalCheckStatus;

    // When admin sets overall to APPROVED, all checks must already be APPROVED
    if (
      dto.status === VerificationStatus.APPROVED &&
      !(verification.nidaCheckStatus === VerificationStatus.APPROVED &&
        verification.licenseCheckStatus === VerificationStatus.APPROVED &&
        verification.legalCheckStatus === VerificationStatus.APPROVED)
    ) {
      throw new BadRequestException(
        'Cannot approve verification: not all individual checks are approved',
      );
    }

    const isApproved = dto.status === VerificationStatus.APPROVED;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: verification.userId },
        data: { isVerified: isApproved },
      });

      const verificationUpdate = await tx.verification.update({
        where: { id },
        data: {
          status: dto.status,
          adminNote: dto.adminNote?.trim() || null,
          nidaCheckStatus: previousNida,
          licenseCheckStatus: previousLicense,
          legalCheckStatus: previousLegal,
          // Record when each identity check was verified for the trust
          // expiry window. Approval requires all checks approved.
          ...(dto.status === VerificationStatus.APPROVED && {
            nidaVerifiedAt: new Date(),
            licenseVerifiedAt: new Date(),
          }),
        },
        include: verificationInclude,
      });

      await tx.verificationHistory.create({
        data: {
          verificationId: id,
          previousStatus,
          newStatus: dto.status,
          previousNidaCheckStatus: previousNida,
          newNidaCheckStatus: previousNida,
          previousLicenseCheckStatus: previousLicense,
          newLicenseCheckStatus: previousLicense,
          previousLegalCheckStatus: previousLegal,
          newLegalCheckStatus: previousLegal,
          changedBy: actorId ?? null,
          note: dto.adminNote,
        },
      });

      return verificationUpdate;
    });

    await this.audit.log(
      actorId ?? null,
      `VERIFICATION_${dto.status}`,
      'Verification',
      id,
      { targetUserId: verification.userId, status: dto.status },
    );

    const note = dto.adminNote?.trim();
    const message =
      dto.status === VerificationStatus.APPROVED
        ? 'Your verification was approved. You are now a verified agent.'
        : dto.status === VerificationStatus.RESUBMISSION_REQUIRED ||
          dto.status === VerificationStatus.REQUEST_CHANGES
          ? `Changes requested on your verification${note ? `: ${note}` : '. Please review and resubmit.'}`
          : `Your verification was rejected${note ? `: ${note}` : '. Please check your documents and resubmit.'}`;

    await this.notifications.notify(
      verification.userId,
      dto.status === VerificationStatus.APPROVED
        ? 'Verification approved'
        : dto.status === VerificationStatus.RESUBMISSION_REQUIRED ||
          dto.status === VerificationStatus.REQUEST_CHANGES
          ? 'Verification changes requested'
          : 'Verification rejected',
      message,
    );

    return updated;
  }

  async updateCheckStatus(
    verificationId: string,
    checkType: 'nida' | 'license' | 'legal',
    dto: UpdateCheckStatusDto,
    actorId?: string,
  ) {
    const verification = await this.prisma.verification.findUnique({
      where: { id: verificationId },
      include: verificationInclude,
    });

    if (!verification) {
      throw new NotFoundException('Verification not found');
    }

    const checkField = `${checkType}CheckStatus` as const;
    const previousStatus = verification.status;
    const previousCheck = verification[checkField];
    const newCheck = dto.status;

    const nidaStatus =
      checkType === 'nida' ? newCheck : verification.nidaCheckStatus;
    const licenseStatus =
      checkType === 'license' ? newCheck : verification.licenseCheckStatus;
    const legalStatus =
      checkType === 'legal' ? newCheck : verification.legalCheckStatus;

    const newOverall = computeOverallStatus(nidaStatus, licenseStatus, legalStatus);

    const updated = await this.prisma.$transaction(async (tx) => {
      const verificationUpdate = await tx.verification.update({
        where: { id: verificationId },
        data: {
          [checkField]: newCheck,
          status: newOverall,
          adminNote: dto.note?.trim() || null,
        },
        include: verificationInclude,
      });

      await tx.verificationHistory.create({
        data: {
          verificationId,
          previousStatus,
          newStatus: verificationUpdate.status,
          previousNidaCheckStatus:
            checkType === 'nida' ? previousCheck : verification.nidaCheckStatus,
          newNidaCheckStatus:
            checkType === 'nida' ? newCheck : verification.nidaCheckStatus,
          previousLicenseCheckStatus:
            checkType === 'license'
              ? previousCheck
              : verification.licenseCheckStatus,
          newLicenseCheckStatus:
            checkType === 'license' ? newCheck : verification.licenseCheckStatus,
          previousLegalCheckStatus:
            checkType === 'legal' ? previousCheck : verification.legalCheckStatus,
          newLegalCheckStatus:
            checkType === 'legal' ? newCheck : verification.legalCheckStatus,
          changedBy: actorId ?? null,
          note: dto.note,
        },
      });

      // If all checks are approved, mark user as verified
      if (
        verificationUpdate.nidaCheckStatus === VerificationStatus.APPROVED &&
        verificationUpdate.licenseCheckStatus === VerificationStatus.APPROVED &&
        verificationUpdate.legalCheckStatus === VerificationStatus.APPROVED
      ) {
        await tx.user.update({
          where: { id: verification.userId },
          data: { isVerified: true },
        });
      }

      return verificationUpdate;
    });

    await this.audit.log(
      actorId ?? null,
      `VERIFICATION_${checkType.toUpperCase()}_${dto.status}`,
      'Verification',
      verificationId,
      {
        targetUserId: verification.userId,
        checkType,
        status: dto.status,
      },
    );

    const message =
      dto.status === VerificationStatus.APPROVED
        ? `Your ${checkType} check was approved.`
        : dto.status === VerificationStatus.RESUBMISSION_REQUIRED ||
          dto.status === VerificationStatus.REQUEST_CHANGES
          ? `Changes requested on your ${checkType} check.`
          : `Your ${checkType} check was rejected.`;

    await this.notifications.notify(
      verification.userId,
      `${checkType.charAt(0).toUpperCase() + checkType.slice(1)} check updated`,
      message,
    );

    return updated;
  }

  async canAccessDocuments(
    verificationId: string,
    actorId: string,
    actorRole: Role,
  ): Promise<boolean> {
    const verification = await this.prisma.verification.findUnique({
      where: { id: verificationId },
      select: { userId: true },
    });

    if (!verification) {
      return false;
    }

    return actorRole === Role.ADMIN || verification.userId === actorId;
  }

  private detectFileType(buffer: Buffer): string | null {
    if (
      buffer.length >= 4 &&
      buffer.subarray(0, 4).toString() === '%PDF'
    ) {
      return 'pdf';
    }

    if (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    ) {
      return 'jpg';
    }

    if (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([
          137, 80, 78, 71, 13, 10, 26, 10,
        ]),
      )
    ) {
      return 'png';
    }

    return null;
  }

  async uploadDocument(
    userId: string,
    documentType: VerificationDocumentType,
    file: Express.Multer.File,
  ) {
    await this.requireAgent(userId);

    if (!file?.buffer?.length) {
      throw new BadRequestException('File required');
    }

    if (file.size > 5 * 1024 * 1024) {
      throw new BadRequestException('File too large');
    }

    const extension = this.detectFileType(file.buffer);

    if (!extension) {
      throw new BadRequestException(
        'Only PDF, JPEG and PNG files are accepted',
      );
    }

    const verification =
      await this.prisma.verification.findUnique({
        where: { userId },
        select: {
          id: true,
          status: true,
        },
      });

    if (!verification) {
      throw new NotFoundException(
        'Submit a verification application first',
      );
    }

    if (verification.status !== 'PENDING') {
      throw new ForbiddenException(
        'Documents cannot be changed in this status',
      );
    }

    const existing =
      await this.prisma.verificationDocument.findFirst({
        where: {
          verificationId: verification.id,
          documentType,
        },
      });

    if (existing) {
      throw new ConflictException(
        'Document of this type already submitted',
      );
    }

    const root = process.env.PRIVATE_UPLOAD_DIR;

    if (!root) {
      throw new Error('PRIVATE_UPLOAD_DIR is not configured');
    }

    const storageKey = `${randomUUID()}.${extension}`;

    const filePath = join(root, storageKey);

    // Never use a filename provided by the user.
    await fs.writeFile(filePath, file.buffer, {
      flag: 'wx',
      mode: 0o600,
    });

    try {
      const document =
        await this.prisma.verificationDocument.create({
          data: {
            verificationId: verification.id,
            documentType,
            storageKey,
          },
          select: {
            id: true,
            documentType: true,
            uploadedAt: true,
          },
        });

      return {
        message: 'Document uploaded successfully',
        document,
      };
    } catch (error) {
      await fs.unlink(filePath).catch(() => undefined);
      throw error;
    }
  }

  private async deleteUpload(storageKey: string): Promise<void> {
    const root = process.env.PRIVATE_UPLOAD_DIR;
    if (!root) return;

    // storageKey is generated server-side (UUID + extension). Never trust
    // client input; refuse any value that could escape the private root.
    if (
      storageKey.includes('/') ||
      storageKey.includes('\\') ||
      storageKey === '.' ||
      storageKey === '..'
    ) {
      return;
    }

    const filePath = join(root, storageKey);
    if (!filePath.startsWith(root + sep)) return;

    await fs.unlink(filePath).catch(() => undefined);
  }

  async resubmit(userId: string) {
    await this.requireAgent(userId);

    const existing = await this.prisma.verification.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        nidaCheckStatus: true,
        licenseCheckStatus: true,
        legalCheckStatus: true,
        documents: {
          select: { storageKey: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException(
        'Submit a verification application first',
      );
    }

    const resubmittable: VerificationStatus[] = [
      VerificationStatus.REJECTED,
      VerificationStatus.REQUEST_CHANGES,
      VerificationStatus.RESUBMISSION_REQUIRED,
    ];

    if (!resubmittable.includes(existing.status)) {
      throw new ConflictException(
        'No resubmission is required for this application',
      );
    }

    const previousStatus = existing.status;
    const storageKeys = existing.documents.map(
      (document) => document.storageKey,
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.verificationDocument.deleteMany({
        where: { verificationId: existing.id },
      });

      const verification = await tx.verification.update({
        where: { id: existing.id },
        data: {
          status: VerificationStatus.PENDING,
          nidaStatus: IdentityCheckStatus.NOT_CHECKED,
          licenseStatus: IdentityCheckStatus.NOT_CHECKED,
          nidaCheckStatus: VerificationStatus.NOT_SUBMITTED,
          licenseCheckStatus: VerificationStatus.NOT_SUBMITTED,
          legalCheckStatus: VerificationStatus.NOT_SUBMITTED,
          rejectionReason: null,
          adminNote: null,
          reviewedById: null,
          reviewedAt: null,
          // Clear legacy PII fields so stale data is not re-surfaced.
          nidaNumber: null,
          drivingLicense: null,
          nidaDocument: null,
          licenseDocument: null,
          profilePhoto: null,
          selfieVerification: null,
        },
        select: {
          id: true,
          status: true,
          submittedAt: true,
        },
      });

      await tx.verificationHistory.create({
        data: {
          verificationId: existing.id,
          previousStatus,
          newStatus: VerificationStatus.PENDING,
          previousNidaCheckStatus: existing.nidaCheckStatus,
          newNidaCheckStatus: VerificationStatus.NOT_SUBMITTED,
          previousLicenseCheckStatus: existing.licenseCheckStatus,
          newLicenseCheckStatus: VerificationStatus.NOT_SUBMITTED,
          previousLegalCheckStatus: existing.legalCheckStatus,
          newLegalCheckStatus: VerificationStatus.NOT_SUBMITTED,
          performedById: userId,
          reason: 'Resubmitted after rejection or requested changes',
        },
      });

      return verification;
    });

    for (const key of storageKeys) {
      await this.deleteUpload(key);
    }

    await this.audit.log(
      userId,
      'VERIFICATION_RESUBMITTED',
      'Verification',
      existing.id,
      { previousStatus, status: updated.status },
    );

    return updated;
  }

  async getDocumentForDownload(
    documentId: string,
    actorId: string,
    actorRole: Role,
  ): Promise<{
    filePath: string;
    documentType: VerificationDocumentType;
  }> {
    const document =
      await this.prisma.verificationDocument.findUnique({
        where: { id: documentId },
        select: {
          id: true,
          documentType: true,
          storageKey: true,
          verification: { select: { userId: true } },
        },
      });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (
      actorRole !== Role.ADMIN &&
      document.verification.userId !== actorId
    ) {
      throw new ForbiddenException(
        'Not allowed to access this document',
      );
    }

    const root = process.env.PRIVATE_UPLOAD_DIR;
    if (!root) {
      throw new InternalServerErrorException(
        'Private storage is not configured',
      );
    }

    // storageKey is generated server-side, but validate defensively.
    if (
      document.storageKey.includes('/') ||
      document.storageKey.includes('\\') ||
      document.storageKey === '.' ||
      document.storageKey === '..'
    ) {
      throw new NotFoundException('Document not found');
    }

    const filePath = join(root, document.storageKey);
    if (!filePath.startsWith(root + sep)) {
      throw new NotFoundException('Document not found');
    }

    try {
      await fs.access(filePath);
    } catch {
      throw new NotFoundException('Document file not found');
    }

    return {
      filePath,
      documentType: document.documentType,
    };
  }
}