import {
  Injectable,
  Logger,
} from "@nestjs/common";

import { Interval } from "@nestjs/schedule";

import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class EmailMonitorService {
  private readonly logger = new Logger(
    EmailMonitorService.name,
  );

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // MONITOR EMAIL DELIVERY HEALTH
  // ==========================================

  @Interval(60000)
  async checkDeliveryHealth() {
    try {
      const now = new Date();

      const delayedCutoff = new Date(
        now.getTime() - 15 * 60 * 1000,
      );

      // Pending messages older than 15 minutes

      const delayedCount =
        await this.prisma.emailOutbox.count({
          where: {
            status: "PENDING",

            createdAt: {
              lt: delayedCutoff,
            },
          },
        });

      // Failed messages

      const failedCount =
        await this.prisma.emailOutbox.count({
          where: {
            status: "FAILED",
          },
        });

      // Messages requiring reconciliation

      const reviewCount =
        await this.prisma.emailOutbox.count({
          where: {
            status: "NEEDS_REVIEW",
          },
        });

      // Jobs whose sending leases have expired

      const expiredSendingCount =
        await this.prisma.emailOutbox.count({
          where: {
            status: "SENDING",

            lockedUntil: {
              lt: now,
            },
          },
        });

      if (
        delayedCount > 0 ||
        failedCount > 0 ||
        reviewCount > 0 ||
        expiredSendingCount > 0
      ) {
        this.logger.warn(
          [
            "Email delivery attention required",
            `Delayed: ${delayedCount}`,
            `Failed: ${failedCount}`,
            `NeedsReview: ${reviewCount}`,
            `ExpiredSending: ${expiredSendingCount}`,
          ].join(" | "),
        );
      }
    } catch (error) {
      this.logger.error(
        `Email delivery health check failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
