import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";

import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class EmailAdminService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // STEP 1: VERIFY ADMINISTRATOR PERMISSION
  // ==========================================

  private async requireAdministrator(
    administratorId: string,
  ) {
    if (!administratorId) {
      throw new UnauthorizedException(
        "Authentication required",
      );
    }

    const administrator =
      await this.prisma.user.findUnique({
        where: {
          id: administratorId,
        },

        select: {
          id: true,
          role: true,
          accountStatus: true,
        },
      });

    if (
      !administrator ||
      administrator.role !== "ADMIN" ||
      administrator.accountStatus !== "ACTIVE"
    ) {
      throw new ForbiddenException(
        "Administrator permission required",
      );
    }

    return administrator;
  }

  // ==========================================
  // STEP 2: GET EMAIL DELIVERY STATISTICS
  // ==========================================

  async getStatistics(
    administratorId: string,
  ) {
    await this.requireAdministrator(
      administratorId,
    );

    const [
      pending,
      sending,
      sent,
      failed,
      skipped,
      needsReview,
    ] = await Promise.all([
      this.prisma.emailOutbox.count({
        where: {
          status: "PENDING",
        },
      }),

      this.prisma.emailOutbox.count({
        where: {
          status: "SENDING",
        },
      }),

      this.prisma.emailOutbox.count({
        where: {
          status: "SENT",
        },
      }),

      this.prisma.emailOutbox.count({
        where: {
          status: "FAILED",
        },
      }),

      this.prisma.emailOutbox.count({
        where: {
          status: "SKIPPED",
        },
      }),

      this.prisma.emailOutbox.count({
        where: {
          status: "NEEDS_REVIEW",
        },
      }),
    ]);

    return {
      pending,
      sending,
      sent,
      failed,
      skipped,
      needsReview,

      total:
        pending +
        sending +
        sent +
        failed +
        skipped +
        needsReview,
    };
  }

  // ==========================================
  // STEP 3: LIST EMAILS NEEDING REVIEW
  // ==========================================

  async getReviewQueue(
    administratorId: string,
    take = 20,
  ) {
    await this.requireAdministrator(
      administratorId,
    );

    const limit = Math.min(
      Math.max(Math.trunc(take) || 20, 1),
      50,
    );

    const jobs =
      await this.prisma.emailOutbox.findMany({
        where: {
          status: "NEEDS_REVIEW",
        },

        select: {
          id: true,
          notificationId: true,
          status: true,
          attempts: true,
          createdAt: true,
          nextAttemptAt: true,
          lockedUntil: true,
        },

        orderBy: [
          {
            createdAt: "asc",
          },
          {
            id: "asc",
          },
        ],

        take: limit,
      });

    return {
      count: jobs.length,
      jobs,
    };
  }

  // ==========================================
  // STEP 4: INSPECT A DELIVERY JOB
  // ==========================================

  async getJob(
    administratorId: string,
    jobId: string,
  ) {
    await this.requireAdministrator(
      administratorId,
    );

    const job =
      await this.prisma.emailOutbox.findUnique({
        where: {
          id: jobId,
        },

        select: {
          id: true,
          notificationId: true,
          status: true,
          attempts: true,
          createdAt: true,
          nextAttemptAt: true,
          lockedUntil: true,
          sentAt: true,
        },
      });

    if (!job) {
      throw new NotFoundException(
        "Email delivery job not found",
      );
    }

    return job;
  }

  // ==========================================
  // STEP 5: CLOSE AN INVESTIGATED JOB
  // WITHOUT RESENDING AN EMAIL
  // ==========================================

  async closeWithoutResending(
    administratorId: string,
    jobId: string,
    reason: string,
  ) {
    await this.requireAdministrator(
      administratorId,
    );

    const explanation = reason?.trim();

    if (
      !explanation ||
      explanation.length < 20 ||
      explanation.length > 500
    ) {
      throw new BadRequestException(
        "Provide a reason between 20 and 500 characters",
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const job =
          await tx.emailOutbox.findUnique({
            where: {
              id: jobId,
            },

            select: {
              id: true,
              status: true,
            },
          });

        if (!job) {
          throw new NotFoundException(
            "Email delivery job not found",
          );
        }

        if (
          job.status !== "NEEDS_REVIEW"
        ) {
          throw new ConflictException(
            "Only jobs requiring review can be closed",
          );
        }

        const updated =
          await tx.emailOutbox.updateMany({
            where: {
              id: jobId,
              status: "NEEDS_REVIEW",
            },

            data: {
              status: "SKIPPED",
              lockedUntil: null,
              claimToken: null,
              lastError: null,
            },
          });

        if (updated.count !== 1) {
          throw new ConflictException(
            "Email job was modified by another process",
          );
        }

        await tx.emailReconciliationAudit.create({
          data: {
            emailOutboxId: jobId,

            administratorId,

            action:
              "CLOSED_WITHOUT_RESENDING",

            previousStatus:
              "NEEDS_REVIEW",

            newStatus:
              "SKIPPED",

            reason: explanation,
          },
        });

        return {
          id: jobId,

          status: "SKIPPED",

          message:
            "Email job closed without resending",
        };
      },
    );
  }

  // ==========================================
  // STEP 7: VIEW RECONCILIATION AUDIT HISTORY
  // ==========================================

  async getAuditHistory(
    administratorId: string,
    jobId: string,
  ) {
    await this.requireAdministrator(
      administratorId,
    );

    return this.prisma.emailReconciliationAudit.findMany({
      where: {
        emailOutboxId: jobId,
      },

      select: {
        id: true,
        administratorId: true,
        action: true,
        previousStatus: true,
        newStatus: true,
        reason: true,
        createdAt: true,
      },

      orderBy: {
        createdAt: "desc",
      },

      take: 50,
    });
  }
}
