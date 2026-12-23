// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL CORRELATION SERVICE
// SPRINT 49 - STEP 12.20.2
// ==========================================

import { Injectable } from "@nestjs/common";

import {
  createHmac,
  randomUUID,
} from "node:crypto";

import {
  PrismaService,
} from "../prisma/prisma.service";

@Injectable()
export class EmailCorrelationService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // GENERATE AN OPAQUE DELIVERY ATTEMPT TOKEN
  // ==========================================

  createAttemptToken(): string {
    return randomUUID();
  }

  // ==========================================
  // HASH EMAIL ADDRESS
  // ==========================================

  hashEmail(email: string): string {
    const secret =
      process.env.EMAIL_EVENT_HASH_SECRET;

    if (
      !secret ||
      secret.length < 32
    ) {
      throw new Error(
        "Email event hashing is not configured",
      );
    }

    return createHmac(
      "sha256",
      secret,
    )
      .update(
        email.trim().toLowerCase(),
      )
      .digest("hex");
  }

  // ==========================================
  // REGISTER AN ATTEMPT BEFORE SMTP SUBMISSION
  // ==========================================

  async registerAttempt(
    jobId: string,
    claimToken: string,
    recipientEmail: string,
  ) {
    const attemptToken =
      this.createAttemptToken();

    const recipientEmailHash =
      this.hashEmail(recipientEmail);

    const result =
      await this.prisma.emailOutbox.updateMany({
        where: {
          id: jobId,

          status: "SENDING",

          claimToken,

          deliveryAttemptToken: null,
        },

        data: {
          deliveryAttemptToken:
            attemptToken,

          recipientEmailHash,
        },
      });

    if (result.count !== 1) {
      throw new Error(
        "Unable to register email delivery attempt",
      );
    }

    return {
      attemptToken,
      recipientEmailHash,
    };
  }
}
