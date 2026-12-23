import {
  Injectable,
  Logger,
} from "@nestjs/common";

import {
  Interval,
} from "@nestjs/schedule";

import {
  PrismaService,
} from "../prisma/prisma.service";

@Injectable()
export class EmailDeliveryMonitorService {
  private readonly logger =
    new Logger(
      EmailDeliveryMonitorService.name,
    );

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // MONITOR EMAIL DELIVERY RELIABILITY
  // ==========================================

  @Interval(60000)
  async monitorDelivery() {
    try {
      const [
        pending,
        sending,
        needsReview,
        hardBounces,
        complaints,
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
            status: "NEEDS_REVIEW",
          },
        }),

        this.prisma.emailSuppression.count({
          where: {
            reason: "HARD_BOUNCE",
          },
        }),

        this.prisma.emailSuppression.count({
          where: {
            reason: "COMPLAINT",
          },
        }),
      ]);

      if (
        needsReview > 0 ||
        hardBounces > 0 ||
        complaints > 0
      ) {
        this.logger.warn(
          [
            "Email reliability attention required",
            `Pending: ${pending}`,
            `Sending: ${sending}`,
            `Needs review: ${needsReview}`,
            `Suppressed hard bounces: ${hardBounces}`,
            `Suppressed complaints: ${complaints}`,
          ].join(" | "),
        );
      }
    } catch {
      this.logger.error(
        "Unable to monitor email reliability",
      );
    }
  }
}
