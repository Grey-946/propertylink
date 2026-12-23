// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL DELIVERY RECONCILIATION SERVICE
// SPRINT 49 - STEP 12.21.2
// ==========================================

import {
  Injectable,
  Logger,
} from "@nestjs/common";

import {
  Interval,
} from "@nestjs/schedule";

import {
  createHmac,
} from "node:crypto";

import {
  EmailSuppressionReason,
} from "@prisma/client";

import {
  Prisma,
} from "@prisma/client";

import {
  PrismaService,
} from "../prisma/prisma.service";

@Injectable()
export class EmailReconciliationService {
  private readonly logger =
    new Logger(EmailReconciliationService.name);

  private running = false;

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // STEP 1: HASH EMAIL ADDRESS
  // ==========================================

  private hashEmail(email: string): string {
    const secret =
      process.env.EMAIL_EVENT_HASH_SECRET;

    if (!secret || secret.length < 32) {
      throw new Error(
        "Email event hash secret is not configured",
      );
    }

    return createHmac("sha256", secret)
      .update(email.trim().toLowerCase())
      .digest("hex");
  }

  // ==========================================
  // STEP 2: SCHEDULE RECONCILIATION
  // ==========================================

  @Interval(60000)
  async reconcileEvents() {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      const events =
        await this.prisma.emailProviderEvent.findMany({
          where: {
            provider: "SENDGRID",

            reconciliationStatus: "PENDING",
          },

          select: {
            id: true,
          },

          orderBy: {
            receivedAt: "asc",
          },

          take: 50,
        });

      for (const event of events) {
        try {
          await this.reconcileEvent(event.id);
        } catch {
          this.logger.error(
            `Could not reconcile event ${event.id}`,
          );
        }
      }
    } catch {
      this.logger.error(
        "Email delivery reconciliation failed",
      );
    } finally {
      this.running = false;
    }
  }

  // ==========================================
  // STEP 3: RECONCILE ONE PROVIDER EVENT
  // ==========================================

  private async reconcileEvent(
    eventId: string,
  ) {
    const event =
      await this.prisma.emailProviderEvent.findUnique({
        where: {
          id: eventId,
        },
      });

    if (
      !event ||
      event.reconciliationStatus !== "PENDING"
    ) {
      return;
    }

    // ======================================
    // STEP 4: REQUIRE ATTEMPT CORRELATION
    // ======================================

    if (!event.deliveryAttemptToken) {
      await this.markReview(eventId);
      return;
    }

    const job =
      await this.prisma.emailOutbox.findUnique({
        where: {
          deliveryAttemptToken:
            event.deliveryAttemptToken,
        },

        select: {
          id: true,
          notificationId: true,
          recipientEmailHash: true,
        },
      });

    if (
      !job ||
      !job.recipientEmailHash ||
      job.recipientEmailHash !==
        event.recipientHash
    ) {
      await this.markReview(eventId);
      return;
    }

    // ======================================
    // STEP 5: GET NOTIFICATION RECIPIENT
    // ======================================

    const notification =
      await this.prisma.notification.findUnique({
        where: {
          id: job.notificationId,
        },

        select: {
          userId: true,

          user: {
            select: {
              email: true,
            },
          },
        },
      });

    if (
      !notification ||
      !notification.user.email
    ) {
      await this.markReview(eventId);
      return;
    }

    // ======================================
    // STEP 6: CLASSIFY PROVIDER EVENT
    // ======================================

    const hardBounce =
      event.eventType === "bounce" &&
      event.bounceType === "bounce";

    const complaint =
      event.eventType === "spamreport";

    if (
      !hardBounce &&
      !complaint
    ) {
      await this.markProcessed(eventId);
      return;
    }

    // ======================================
    // STEP 7: CHECK CURRENT EMAIL ADDRESS
    // ======================================

    if (
      notification.user.email.trim()
        .toLowerCase() === ""
    ) {
      await this.markReview(eventId);
      return;
    }

    // ======================================
    // STEP 8: PROTECT AGAINST CHANGED EMAIL
    // ======================================

    const currentHash =
      this.hashEmail(notification.user.email);

    if (currentHash !== event.recipientHash) {
      await this.markReview(eventId);
      return;
    }

    // ======================================
    // STEP 9: ATOMIC SUPPRESSION TRANSACTION
    // ======================================

    const reason: EmailSuppressionReason =
      complaint ? "COMPLAINT" : "HARD_BOUNCE";

    const normalizedEmail =
      notification.user.email.trim().toLowerCase();

    await this.prisma.$transaction(
      async (tx) => {
        const currentUser =
          await tx.user.findUnique({
            where: {
              id: notification.userId,
            },

            select: {
              email: true,
            },
          });

        if (
          !currentUser ||
          !currentUser.email ||
          currentUser.email.trim().toLowerCase() !==
            normalizedEmail
        ) {
          throw new Error(
            "Recipient email changed during reconciliation",
          );
        }

        const ownershipCheck =
          await tx.user.updateMany({
            where: {
              id: notification.userId,

              email: currentUser.email,
            },

            data: {
              email: currentUser.email,
            },
          });

        if (ownershipCheck.count !== 1) {
          throw new Error(
            "Recipient email changed during reconciliation",
          );
        }

        await tx.emailSuppression.upsert({
          where: {
            userId_email: {
              userId: notification.userId,
              email: normalizedEmail,
            },
          },

          create: {
            userId: notification.userId,
            email: normalizedEmail,
            reason,
          },

          update: {
            reason:
              reason === "COMPLAINT"
                ? "COMPLAINT"
                : undefined,
          },
        });

        await tx.emailProviderEvent.updateMany({
          where: {
            id: eventId,

            reconciliationStatus: "PENDING",
          },

          data: {
            reconciliationStatus: "PROCESSED",

            reconciledAt: new Date(),
          },
        });
      },

      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,

        maxWait: 5000,

        timeout: 10000,
      },
    );
  }

  // ==========================================
  // STEP 10: MARK EVENT AS PROCESSED
  // ==========================================

  private async markProcessed(
    eventId: string,
  ) {
    await this.prisma.emailProviderEvent.updateMany({
      where: {
        id: eventId,

        reconciliationStatus: "PENDING",
      },

      data: {
        reconciliationStatus: "PROCESSED",

        reconciledAt: new Date(),
      },
    });
  }

  // ==========================================
  // STEP 11: REQUIRE MANUAL INVESTIGATION
  // ==========================================

  private async markReview(
    eventId: string,
  ) {
    await this.prisma.emailProviderEvent.updateMany({
      where: {
        id: eventId,

        reconciliationStatus: "PENDING",
      },

      data: {
        reconciliationStatus: "NEEDS_REVIEW",
      },
    });
  }
}
