// ==========================================
// PROPERTYLINK TANZANIA
// SENDGRID EVENT WEBHOOK SERVICE
// SPRINT 49 - STEP 12.19.4
// ==========================================

import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";

import {
  createHmac,
  createPublicKey,
  verify,
} from "node:crypto";

import { PrismaService } from "../../prisma/prisma.service";

interface SendGridEvent {
  sg_event_id?: unknown;
  event?: unknown;
  email?: unknown;
  timestamp?: unknown;
  "smtp-id"?: unknown;
  pl_attempt?: unknown;
  type?: unknown;
}

@Injectable()
export class SendGridWebhookService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  private getConfiguration() {
    const enabled =
      process.env.SENDGRID_WEBHOOK_ENABLED === "true";

    const publicKey =
      process.env.SENDGRID_WEBHOOK_PUBLIC_KEY;

    const hashSecret =
      process.env.EMAIL_EVENT_HASH_SECRET;

    if (
      !enabled ||
      !publicKey ||
      !hashSecret ||
      hashSecret.length < 32
    ) {
      throw new ServiceUnavailableException(
        "Email webhook integration unavailable",
      );
    }

    return { publicKey, hashSecret };
  }

  private verifySignature(
    rawBody: Buffer,
    signature: string,
    timestamp: string,
    publicKey: string,
  ): boolean {
    try {
      const key = createPublicKey({
        key: Buffer.from(publicKey, "base64"),
        format: "der",
        type: "spki",
      });

      const signedContent = Buffer.concat([
        Buffer.from(timestamp, "utf8"),
        rawBody,
      ]);

      return verify(
        "sha256",
        signedContent,
        key,
        Buffer.from(signature, "base64"),
      );
    } catch {
      return false;
    }
  }

  private hashEmail(
    email: string,
    secret: string,
  ): string {
    return createHmac("sha256", secret)
      .update(email.trim().toLowerCase())
      .digest("hex");
  }

  async processWebhook(
    rawBody: Buffer,
    signature: string,
    timestamp: string,
  ) {
    const configuration = this.getConfiguration();

    if (
      !Buffer.isBuffer(rawBody) ||
      rawBody.length === 0 ||
      !signature ||
      !timestamp
    ) {
      throw new UnauthorizedException(
        "Invalid webhook request",
      );
    }

    const validSignature = this.verifySignature(
      rawBody,
      signature,
      timestamp,
      configuration.publicKey,
    );

    if (!validSignature) {
      throw new UnauthorizedException(
        "Invalid webhook signature",
      );
    }

    let payload: unknown;

    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new BadRequestException(
        "Invalid webhook JSON",
      );
    }

    if (
      !Array.isArray(payload) ||
      payload.length > 1000
    ) {
      throw new BadRequestException(
        "Invalid webhook event batch",
      );
    }

    const events = [];

    for (const item of payload) {
      if (
        !item ||
        typeof item !== "object" ||
        Array.isArray(item)
      ) {
        throw new BadRequestException(
          "Invalid webhook event",
        );
      }

      const event = item as SendGridEvent;

      if (
        typeof event.sg_event_id !== "string" ||
        !event.sg_event_id ||
        typeof event.event !== "string" ||
        !event.event ||
        typeof event.email !== "string" ||
        typeof event.timestamp !== "number"
      ) {
        throw new BadRequestException(
          "Invalid webhook event fields",
        );
      }

      if (!Number.isSafeInteger(event.timestamp)) {
        throw new BadRequestException(
          "Invalid event timestamp",
        );
      }

      const occurredAt = new Date(
        event.timestamp * 1000,
      );

      if (Number.isNaN(occurredAt.getTime())) {
        throw new BadRequestException(
          "Invalid event date",
        );
      }

      const recipient =
        event.email.trim().toLowerCase();

      if (
        recipient.length < 3 ||
        recipient.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
      ) {
        throw new BadRequestException(
          "Invalid recipient address",
        );
      }

      events.push({
        provider: "SENDGRID",
        providerEventId: event.sg_event_id,
        eventType: event.event,

        deliveryAttemptToken:
          typeof event.pl_attempt === "string" &&
          /^[0-9a-f-]{36}$/i.test(
            event.pl_attempt,
          )
            ? event.pl_attempt
            : null,

        bounceType:
          typeof event.type === "string"
            ? event.type.slice(0, 50)
            : null,

        recipientHash: this.hashEmail(
          recipient,
          configuration.hashSecret,
        ),

        smtpMessageId:
          typeof event["smtp-id"] === "string"
            ? event["smtp-id"].slice(0, 500)
            : null,

        occurredAt,
      });
    }

    const result =
      await this.prisma.emailProviderEvent.createMany({
        data: events,
        skipDuplicates: true,
      });

    return {
      received: payload.length,
      inserted: result.count,
      duplicatesOrPreviouslyStored:
        payload.length - result.count,
    };
  }
}
