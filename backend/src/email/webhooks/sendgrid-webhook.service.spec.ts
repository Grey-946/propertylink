// ==========================================
// PROPERTYLINK TANZANIA
// SENDGRID WEBHOOK SERVICE TESTS
// SPRINT 49 - STEP 12.19.8
// ==========================================

jest.mock("@nestjs/common", () => {
  const Injectable = () => () => {};
  return {
    Injectable,
    ServiceUnavailableException: class extends Error {},
    UnauthorizedException: class extends Error {},
    BadRequestException: class extends Error {},
  };
});

import {
  ServiceUnavailableException,
  UnauthorizedException,
  BadRequestException,
} from "@nestjs/common";

import {
  createHmac,
  createPrivateKey,
  generateKeyPairSync,
  sign,
  createPublicKey,
} from "node:crypto";

import {
  SendGridWebhookService,
} from "./sendgrid-webhook.service";

import {
  PrismaService,
} from "../../prisma/prisma.service";

describe("SendGridWebhookService", () => {
  const prisma = {
    emailProviderEvent: {
      createMany: jest.fn(),
    },
  };

  let service: SendGridWebhookService;

  const originalEnabled =
    process.env.SENDGRID_WEBHOOK_ENABLED;

  const originalPublicKey =
    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY;

  const originalHashSecret =
    process.env.EMAIL_EVENT_HASH_SECRET;

  // ==========================================
  // TEST KEY PAIR HELPER
  // ==========================================

  function generateTestKeyPair() {
    const {
      publicKey: pubDer,
      privateKey: privDer,
    } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
      publicKeyEncoding: {
        type: "spki",
        format: "der",
      },
      privateKeyEncoding: {
        type: "pkcs8",
        format: "der",
      },
    });

    const publicKeyBase64 = pubDer.toString("base64");
    const privateKey = createPrivateKey({
      key: privDer,
      format: "der",
      type: "pkcs8",
    });

    return { publicKeyBase64, privateKey };
  }

  // ==========================================
  // STEP 1: PREPARE TEST ENVIRONMENT
  // ==========================================

  beforeEach(() => {
    jest.clearAllMocks();

    process.env.SENDGRID_WEBHOOK_ENABLED =
      "false";

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      "test-public-key";

    process.env.EMAIL_EVENT_HASH_SECRET =
      "a".repeat(64);

    service = new SendGridWebhookService(
      prisma as unknown as PrismaService,
    );
  });

  // ==========================================
  // STEP 2: RESTORE ENVIRONMENT VARIABLES
  // ==========================================

  afterAll(() => {
    const restore = (
      name: string,
      original: string | undefined,
    ) => {
      if (original === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = original;
      }
    };

    restore(
      "SENDGRID_WEBHOOK_ENABLED",
      originalEnabled,
    );

    restore(
      "SENDGRID_WEBHOOK_PUBLIC_KEY",
      originalPublicKey,
    );

    restore(
      "EMAIL_EVENT_HASH_SECRET",
      originalHashSecret,
    );
  });

  // ==========================================
  // TEST 1: DISABLED WEBHOOK
  // ==========================================

  it(
    "rejects requests when integration is disabled",
    async () => {
      await expect(
        service.processWebhook(
          Buffer.from("[]"),
          "invalid-signature",
          "123",
        ),
      ).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    },
  );

  // ==========================================
  // TEST 2: MISSING SIGNATURE
  // ==========================================

  it(
    "rejects missing signatures",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

      await expect(
        service.processWebhook(
          Buffer.from("[]"),
          "",
          "123",
        ),
      ).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );

  // ==========================================
  // TEST 3: INVALID SIGNATURE
  // ==========================================

  it(
    "rejects invalid signatures",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

      await expect(
        service.processWebhook(
          Buffer.from("[]"),
          "invalid-signature",
          "123",
        ),
      ).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );

  // ==========================================
  // TEST 4: DOES NOT STORE UNAUTHENTICATED EVENTS
  // ==========================================

  it(
    "does not store unauthenticated events",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

      await expect(
        service.processWebhook(
          Buffer.from("[]"),
          "invalid-signature",
          "123",
        ),
      ).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(
        prisma.emailProviderEvent.createMany,
      ).not.toHaveBeenCalled();
    },
  );

  // ==========================================
  // TEST 5: EMPTY RAW BODY
  // ==========================================

  it(
    "rejects empty raw body",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

      await expect(
        service.processWebhook(
          Buffer.alloc(0),
          "signature",
          "123",
        ),
      ).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );

  // ==========================================
  // TEST 6: MISSING TIMESTAMP
  // ==========================================

  it(
    "rejects missing timestamp",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

      await expect(
        service.processWebhook(
          Buffer.from("[]"),
          "signature",
          "",
        ),
      ).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );

  // ==========================================
  // TEST 7: INVALID JSON PAYLOAD
  // ==========================================

  it(
    "rejects invalid JSON payload",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const body = Buffer.from("not json");

      const timestamp =
        Math.floor(Date.now() / 1000).toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      await expect(
        service.processWebhook(
          body,
          signature,
          timestamp,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  // ==========================================
  // TEST 8: INVALID EVENT BATCH (NOT ARRAY)
  // ==========================================

  it(
    "rejects non-array payload",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const body = Buffer.from(
        JSON.stringify({ event: "delivered" }),
      );

      const timestamp =
        Math.floor(Date.now() / 1000).toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      await expect(
        service.processWebhook(
          body,
          signature,
          timestamp,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  // ==========================================
  // TEST 9: INVALID EVENT FIELDS
  // ==========================================

  it(
    "rejects events with missing required fields",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const body = Buffer.from(
        JSON.stringify([
          {
            event: "delivered",
            // missing sg_event_id, email, timestamp
          },
        ]),
      );

      const timestamp =
        Math.floor(Date.now() / 1000).toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      await expect(
        service.processWebhook(
          body,
          signature,
          timestamp,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  // ==========================================
  // TEST 10: VALID EVENTS ARE STORED
  // ==========================================

  it(
    "stores valid authenticated events",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const now = Math.floor(Date.now() / 1000);

      const body = Buffer.from(
        JSON.stringify([
          {
            sg_event_id: "evt-1",
            event: "delivered",
            email: "user@example.com",
            timestamp: now,
            "smtp-id": "msg-1",
          },
        ]),
      );

      const timestamp = now.toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      prisma.emailProviderEvent.createMany
        .mockResolvedValue({ count: 1 });

      const result =
        await service.processWebhook(
          body,
          signature,
          timestamp,
        );

      expect(result.received).toBe(1);
      expect(result.inserted).toBe(1);
      expect(result.duplicatesOrPreviouslyStored).toBe(0);

      expect(
        prisma.emailProviderEvent.createMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.arrayContaining([
            expect.objectContaining({
              provider: "SENDGRID",
              providerEventId: "evt-1",
              eventType: "delivered",
              smtpMessageId: "msg-1",
            }),
          ]),
          skipDuplicates: true,
        }),
      );
    },
  );

  // ==========================================
  // TEST 11: DUPLICATE EVENTS ARE SKIPPED
  // ==========================================

  it(
    "skips duplicate provider event IDs",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const now = Math.floor(Date.now() / 1000);

      const body = Buffer.from(
        JSON.stringify([
          {
            sg_event_id: "evt-dup",
            event: "delivered",
            email: "user@example.com",
            timestamp: now,
          },
        ]),
      );

      const timestamp = now.toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      prisma.emailProviderEvent.createMany
        .mockResolvedValue({ count: 0 });

      const result =
        await service.processWebhook(
          body,
          signature,
          timestamp,
        );

      expect(result.received).toBe(1);
      expect(result.inserted).toBe(0);
      expect(result.duplicatesOrPreviouslyStored).toBe(1);
    },
  );

  // ==========================================
  // TEST 12: BATCH SIZE LIMIT
  // ==========================================

  it(
    "rejects batches larger than 1000 events",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const now = Math.floor(Date.now() / 1000);

      const events = Array.from(
        { length: 1001 },
        (_, i) => ({
          sg_event_id: `evt-${i}`,
          event: "delivered",
          email: `user${i}@example.com`,
          timestamp: now,
        }),
      );

      const body = Buffer.from(JSON.stringify(events));

      const timestamp = now.toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      await expect(
        service.processWebhook(
          body,
          signature,
          timestamp,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  // ==========================================
  // TEST 13: INVALID RECIPIENT ADDRESS
  // ==========================================

  it(
    "rejects events with invalid recipient addresses",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const now = Math.floor(Date.now() / 1000);

      const body = Buffer.from(
        JSON.stringify([
          {
            sg_event_id: "evt-bad-email",
            event: "delivered",
            email: "not-an-email",
            timestamp: now,
          },
        ]),
      );

      const timestamp = now.toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      await expect(
        service.processWebhook(
          body,
          signature,
          timestamp,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  // ==========================================
  // TEST 14: EMAIL HASHING IS STABLE
  // ==========================================

  it(
    "hashes recipient email consistently",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "true";

    const { publicKeyBase64, privateKey } =
      generateTestKeyPair();

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      publicKeyBase64;

      const now = Math.floor(Date.now() / 1000);

      const body = Buffer.from(
        JSON.stringify([
          {
            sg_event_id: "evt-hash-1",
            event: "delivered",
            email: "User@Example.com",
            timestamp: now,
          },
          {
            sg_event_id: "evt-hash-2",
            event: "bounce",
            email: "user@example.com",
            timestamp: now,
          },
        ]),
      );

      const timestamp = now.toString();

      const signature = sign(
        "sha256",
        Buffer.concat([
          Buffer.from(timestamp, "utf8"),
          body,
        ]),
        privateKey,
      ).toString("base64");

      prisma.emailProviderEvent.createMany
        .mockResolvedValue({ count: 2 });

      await service.processWebhook(
        body,
        signature,
        timestamp,
      );

      const createCall =
        prisma.emailProviderEvent.createMany.mock
          .calls[0][0];

      const data = createCall.data as Array<{
        recipientHash: string;
      }>;

      expect(data[0].recipientHash).toBe(
        data[1].recipientHash,
      );
      expect(data[0].recipientHash).toHaveLength(64);
    },
  );
});
