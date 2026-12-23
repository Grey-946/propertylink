import {
  Injectable,
  Logger,
} from "@nestjs/common";

import { Interval } from "@nestjs/schedule";

import { randomUUID } from "node:crypto";

import { PrismaService } from "../prisma/prisma.service";

import { EmailService } from "./email.service";

import {
  EmailSuppressionService,
} from "./email-suppression.service";

import {
  EmailCorrelationService,
} from "./email-correlation.service";

import {
  selectNotificationEmailTemplate,
} from "./templates/notification-template-selector";

@Injectable()
export class EmailWorkerService {
  private readonly logger = new Logger(
    EmailWorkerService.name,
  );

  private running = false;

  constructor(
    private readonly prisma: PrismaService,

    private readonly emailService: EmailService,

    private readonly emailSuppression:
      EmailSuppressionService,

    private readonly correlation:
      EmailCorrelationService,
  ) {}

  // =====================================
  // STEP 1: PROCESS EMAIL QUEUE
  // =====================================

  @Interval(30000)
  async processQueue() {
    if (
      this.running ||
      process.env.EMAIL_DELIVERY_ENABLED !== "true"
    ) {
      return;
    }

    this.running = true;

    try {
      const now = new Date();

      // Expired sending jobs need investigation.
      // Never automatically resend ambiguous submissions.

      await this.prisma.emailOutbox.updateMany({
        where: {
          status: "SENDING",

          lockedUntil: {
            lt: now,
          },
        },

        data: {
          status: "NEEDS_REVIEW",
          lockedUntil: null,
          claimToken: null,
          lastError:
            "Previous delivery attempt requires reconciliation",
        },
      });

      // Retrieve eligible pending jobs

      const jobs =
        await this.prisma.emailOutbox.findMany({
          where: {
            status: "PENDING",

            attempts: {
              lt: 5,
            },

            nextAttemptAt: {
              lte: now,
            },
          },

          select: {
            id: true,
          },

          orderBy: {
            createdAt: "asc",
          },

          take: 10,
        });

      for (const job of jobs) {
        await this.processJob(job.id);
      }
    } finally {
      this.running = false;
    }
  }

  private async processJob(id: string) {
    const now = new Date();

    const claimToken = randomUUID();

    const claimed = await this.prisma.emailOutbox.updateMany({
      where: {
        id,
        status: "PENDING",

        attempts: {
          lt: 5,
        },

        nextAttemptAt: {
          lte: now,
        },
      },

      data: {
        status: "SENDING",

        attempts: {
          increment: 1,
        },

        lockedUntil: new Date(
          now.getTime() + 120000,
        ),

        claimToken,
      },
    });

    if (claimed.count !== 1) {
      return;
    }

    const job = await this.prisma.emailOutbox.findUnique({
      where: { id },
    });

    if (!job) return;

    try {
      const notification =
        await this.prisma.notification.findUnique({
          where: {
            id: job.notificationId,
          },

          select: {
            type: true,

            title: true,
            message: true,

            user: {
              select: {
                id: true,
                email: true,
                emailUpdatesEnabled: true,
                accountStatus: true,
              },
            },
          },
        });

      if (
        !notification ||
        !notification.user.emailUpdatesEnabled ||
        notification.user.accountStatus !== "ACTIVE" ||
        !notification.user.email
      ) {
        await this.prisma.emailOutbox.updateMany({
          where: { id },

          data: {
            status: "SKIPPED",
            sentAt: new Date(),
            lockedUntil: null,
            claimToken: null,
          },
        });

        return;
      }

      // ==========================================
      // CHECK RECIPIENT EMAIL SUPPRESSION
      // ==========================================

      const suppressed =
        await this.emailSuppression.isSuppressed(
          notification.user.id,
          notification.user.email,
        );

      if (suppressed) {
        await this.prisma.emailOutbox.updateMany({
          where: {
            id,
            claimToken,
            status: "SENDING",
          },

          data: {
            status: "SKIPPED",
            lockedUntil: null,
            claimToken: null,
            lastError: null,
          },
        });

        return;
      }

      // ==========================================
      // SELECT PROPERTYLINK EMAIL TEMPLATE
      // ==========================================

      const template =
        selectNotificationEmailTemplate(
          String(notification.type),
        );

      // ==========================================
      // REGISTER DELIVERY ATTEMPT
      // ==========================================

      const correlation =
        await this.correlation.registerAttempt(
          id,
          claimToken,
          notification.user.email,
        );

      // ==========================================
      // SEND BRANDED EMAIL
      // ==========================================

      const result =
        await this.emailService.sendTemplateEmail(
          notification.user.email,

          template,

          correlation.attemptToken,
        );

      // ==========================================
      // SMTP ACCEPTANCE CHECK
      // ==========================================

      const accepted = result.accepted.some(
        (address) =>
          address.toLowerCase() ===
          notification.user.email.toLowerCase(),
      );

      if (!accepted) {
        throw new Error(
          "SMTP did not accept the recipient",
        );
      }

      await this.prisma.emailOutbox.updateMany({
        where: { id },

        data: {
          status: "SENT",
          sentAt: new Date(),
          lockedUntil: null,
          claimToken: null,
          lastError: null,
        },
      });

      this.logger.log(
        `Email delivered for outbox job ${id}. MessageId: ${result.messageId}`,
      );
    } catch {
      await this.prisma.emailOutbox.updateMany({
        where: { id },

        data: {
          status: "NEEDS_REVIEW",
          lockedUntil: null,
          claimToken: null,

          lastError: "Email delivery attempt failed",
        },
      });

      this.logger.warn(
        `Email delivery failed for outbox job ${id}`,
      );
    }
  }
}
