// ==========================================
// PROPERTYLINK EMAIL PRODUCTION READINESS
// SPRINT 49 - STEP 12.23.2
// ==========================================

import {
  Injectable,
  Logger,
} from "@nestjs/common";

import {
  PrismaService,
} from "../prisma/prisma.service";

// ==========================================
// PROPERTYLINK EMAIL PRODUCTION READINESS
// ==========================================

export interface EmailReadinessReport {
  ready: boolean;

  problems: string[];

  checks: {
    smtpConfiguration: boolean;

    senderConfiguration: boolean;

    frontendHttps: boolean;

    webhookConfiguration: boolean;

    hashSecretConfiguration: boolean;

    databaseConnectivity: boolean;

    unresolvedJobs: number;

    unresolvedEvents: number;
  };
}

@Injectable()
export class EmailReadinessService {
  private readonly logger =
    new Logger(EmailReadinessService.name);

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // STEP 1: CHECK PRODUCTION READINESS
  // ==========================================

  async checkReadiness(): Promise<EmailReadinessReport> {
    const problems: string[] = [];

    const smtpConfiguration =
      this.checkSmtpConfiguration();

    const senderConfiguration =
      this.checkSenderConfiguration();

    const frontendHttps =
      this.checkFrontendHttps();

    const webhookConfiguration =
      this.checkWebhookConfiguration();

    const hashSecretConfiguration =
      this.checkHashSecretConfiguration();

    let databaseConnectivity = false;

    let unresolvedJobs = 0;

    let unresolvedEvents = 0;

    try {
      await this.prisma.$queryRaw<{ result: number }[]>`SELECT 1`;

      databaseConnectivity = true;

      unresolvedJobs =
        await this.prisma.emailOutbox.count({
          where: {
            status: {
              in: ["PENDING", "SENDING", "NEEDS_REVIEW"],
            },
          },
        });

      unresolvedEvents =
        await this.prisma.emailProviderEvent.count({
          where: {
            reconciliationStatus: "NEEDS_REVIEW",
          },
        });

        if (unresolvedJobs > 0) {
          problems.push("EMAIL_JOBS_REQUIRE_REVIEW");
        }

        if (unresolvedEvents > 0) {
          problems.push("EMAIL_EVENTS_REQUIRE_REVIEW");
        }
    } catch {
      problems.push("EMAIL_DATABASE_UNAVAILABLE");
    }

    if (!smtpConfiguration) {
      problems.push("SMTP_CONFIGURATION_INVALID");
    }

    if (!senderConfiguration) {
      problems.push("SENDER_CONFIGURATION_INVALID");
    }

    if (!frontendHttps) {
      problems.push("FRONTEND_HTTPS_REQUIRED");
    }

    if (!webhookConfiguration) {
      problems.push("SENDGRID_WEBHOOK_NOT_CONFIGURED");
    }

    if (!hashSecretConfiguration) {
      problems.push("EMAIL_HASH_SECRET_INVALID");
    }

    return {
      ready: problems.length === 0,

      problems,

      checks: {
        smtpConfiguration,

        senderConfiguration,

        frontendHttps,

        webhookConfiguration,

        hashSecretConfiguration,

        databaseConnectivity,

        unresolvedJobs,

        unresolvedEvents,
      },
    };
  }

  // ==========================================
  // STEP 2: SMTP CONFIGURATION CHECK
  // ==========================================

  private checkSmtpConfiguration(): boolean {
    const host = process.env.SMTP_HOST;

    const port = Number(process.env.SMTP_PORT);

    const username = process.env.SMTP_USER;

    const password = process.env.SMTP_PASSWORD;

    return Boolean(
      host &&
        username &&
        password &&
        Number.isInteger(port) &&
        port >= 1 &&
        port <= 65535,
    );
  }

  // ==========================================
  // STEP 3: SENDER CONFIGURATION CHECK
  // ==========================================

  private checkSenderConfiguration(): boolean {
    const sender = process.env.EMAIL_FROM;

    return Boolean(
      sender &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender),
    );
  }

  // ==========================================
  // STEP 4: FRONTEND HTTPS CHECK
  // ==========================================

  private checkFrontendHttps(): boolean {
    const frontendUrl =
      process.env.FRONTEND_URL ?? process.env.APP_URL;

    if (!frontendUrl) {
      return false;
    }

    try {
      const url = new URL(frontendUrl);

      return url.protocol === "https:";
    } catch {
      return false;
    }
  }

  // ==========================================
  // STEP 5: WEBHOOK CONFIGURATION CHECK
  // ==========================================

  private checkWebhookConfiguration(): boolean {
    const enabled =
      process.env.SENDGRID_WEBHOOK_ENABLED === "true";

    const publicKey =
      process.env.SENDGRID_WEBHOOK_PUBLIC_KEY;

    return Boolean(
      enabled &&
        publicKey &&
        publicKey.length > 0,
    );
  }

  // ==========================================
  // STEP 6: HASH SECRET CONFIGURATION CHECK
  // ==========================================

  private checkHashSecretConfiguration(): boolean {
    const secret = process.env.EMAIL_EVENT_HASH_SECRET;

    return Boolean(
      secret && secret.length >= 32,
    );
  }
}
