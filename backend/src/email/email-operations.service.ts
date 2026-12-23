// ==========================================
// PROPERTYLINK EMAIL OPERATIONS
// SPRINT 49 - STEP 12.22.2
// ==========================================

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

// ==========================================
// PROPERTYLINK EMAIL OPERATIONS
// ==========================================

export interface EmailOperationsReport {
  generatedAt: string;

  delayedPending: number;

  expiredSending: number;

  failedJobs: number;

  jobsNeedingReview: number;

  eventsNeedingReview: number;

  alerts: string[];
}

@Injectable()
export class EmailOperationsService {
  private readonly logger =
    new Logger(EmailOperationsService.name);

  private running = false;

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // STEP 1: GET DELAY THRESHOLD
  // ==========================================

  private getDelayThreshold(): number {
    const configured = Number(
      process.env.EMAIL_PENDING_ALERT_MINUTES ??
        "15",
    );

    if (
      !Number.isFinite(configured) ||
      configured < 1 ||
      configured > 1440
    ) {
      return 15;
    }

    return configured;
  }

  // ==========================================
  // STEP 2: COLLECT DELIVERY HEALTH
  // ==========================================

  async getHealthReport(): Promise<EmailOperationsReport> {
    const now = new Date();

    const thresholdMinutes =
      this.getDelayThreshold();

    const delayedCutoff = new Date(
      now.getTime() -
        thresholdMinutes * 60_000,
    );

    const [
      delayedPending,
      expiredSending,
      failedJobs,
      jobsNeedingReview,
      eventsNeedingReview,
    ] = await Promise.all([
      // ======================================
      // DELAYED PENDING JOBS
      // ======================================

      this.prisma.emailOutbox.count({
        where: {
          status: "PENDING",

          createdAt: {
            lt: delayedCutoff,
          },
        },
      }),

      // ======================================
      // EXPIRED SENDING LEASES
      // ======================================

      this.prisma.emailOutbox.count({
        where: {
          status: "SENDING",

          lockedUntil: {
            lt: now,
          },
        },
      }),

      // ======================================
      // PERMANENTLY FAILED JOBS
      // ======================================

      this.prisma.emailOutbox.count({
        where: {
          status: "FAILED",
        },
      }),

      // ======================================
      // OUTBOX RECONCILIATION REQUIRED
      // ======================================

      this.prisma.emailOutbox.count({
        where: {
          status: "NEEDS_REVIEW",
        },
      }),

      // ======================================
      // PROVIDER EVENTS NEEDING REVIEW
      // ======================================

      this.prisma.emailProviderEvent.count({
        where: {
          reconciliationStatus:
            "NEEDS_REVIEW",
        },
      }),
    ]);

    // ======================================
    // STEP 3: GENERATE ALERT CODES
    // ======================================

    const alerts: string[] = [];

    if (delayedPending > 0) {
      alerts.push(
        "EMAIL_PENDING_DELAY",
      );
    }

    if (expiredSending > 0) {
      alerts.push(
        "EMAIL_EXPIRED_LEASE",
      );
    }

    if (failedJobs > 0) {
      alerts.push(
        "EMAIL_FAILED_JOBS",
      );
    }

    if (jobsNeedingReview > 0) {
      alerts.push(
        "EMAIL_JOBS_NEED_REVIEW",
      );
    }

    if (eventsNeedingReview > 0) {
      alerts.push(
        "EMAIL_EVENTS_NEED_REVIEW",
      );
    }

    return {
      generatedAt: now.toISOString(),

      delayedPending,

      expiredSending,

      failedJobs,

      jobsNeedingReview,

      eventsNeedingReview,

      alerts,
    };
  }

  // ==========================================
  // STEP 4: SCHEDULE MONITORING
  // ==========================================

  @Interval(60000)
  async monitorOperations() {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      const report =
        await this.getHealthReport();

      if (report.alerts.length > 0) {
        this.logger.warn(
          JSON.stringify({
            component:
              "PROPERTYLINK_EMAIL",

            event:
              "DELIVERY_HEALTH_WARNING",

            ...report,
          }),
        );
      }
    } catch {
      this.logger.error(
        "Unable to inspect email operations",
      );
    } finally {
      this.running = false;
    }
  }
}
