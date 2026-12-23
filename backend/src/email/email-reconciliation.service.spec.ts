// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL RECONCILIATION SERVICE TESTS
// SPRINT 49 - STEP 12.21.7
// ==========================================

jest.mock("@nestjs/common", () => {
  const Injectable = () => () => {};
  return {
    Injectable,
    Logger: class {
      log() {}
      warn() {}
      error() {}
    },
  };
});

jest.mock("@nestjs/schedule", () => ({
  Interval: () => () => {},
}));

import {
  EmailReconciliationService,
} from "./email-reconciliation.service";

import {
  PrismaService,
} from "../prisma/prisma.service";

describe("EmailReconciliationService", () => {
  let service: EmailReconciliationService;

  // ==========================================
  // MOCK PRISMA DATABASE
  // ==========================================

  const prisma = {
    emailProviderEvent: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },

    emailOutbox: {
      findUnique: jest.fn(),
    },

    notification: {
      findUnique: jest.fn(),
    },

    $transaction: jest.fn(),
  };

  // ==========================================
  // SAVE ORIGINAL ENVIRONMENT VARIABLE
  // ==========================================

  const originalSecret =
    process.env.EMAIL_EVENT_HASH_SECRET;

  // ==========================================
  // PREPARE TEST ENVIRONMENT
  // ==========================================

  beforeEach(() => {
    jest.clearAllMocks();

    process.env.EMAIL_EVENT_HASH_SECRET =
      "a".repeat(64);

    prisma.emailProviderEvent.findMany
      .mockResolvedValue([
        {
          id: "event-1",
        },
      ]);

    prisma.emailProviderEvent.updateMany
      .mockResolvedValue({
        count: 1,
      });

    service = new EmailReconciliationService(
      prisma as unknown as PrismaService,
    );
  });

  // ==========================================
  // RESTORE ENVIRONMENT VARIABLE
  // ==========================================

  afterAll(() => {
    if (originalSecret === undefined) {
      delete process.env.EMAIL_EVENT_HASH_SECRET;
    } else {
      process.env.EMAIL_EVENT_HASH_SECRET =
        originalSecret;
    }
  });

  // ==========================================
  // TEST 1: MISSING DELIVERY ATTEMPT
  // ==========================================

  it(
    "requires review when attempt token is missing",
    async () => {
      prisma.emailProviderEvent.findUnique
        .mockResolvedValue({
          id: "event-1",

          provider: "SENDGRID",

          reconciliationStatus: "PENDING",

          deliveryAttemptToken: null,
        });

      await service.reconcileEvents();

      expect(
        prisma.emailProviderEvent.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reconciliationStatus: "NEEDS_REVIEW",
          }),
        }),
      );
    },
  );

  // ==========================================
  // TEST 2: UNKNOWN DELIVERY ATTEMPT
  // ==========================================

  it(
    "requires review for an unknown attempt",
    async () => {
      prisma.emailProviderEvent.findUnique
        .mockResolvedValue({
          id: "event-1",

          provider: "SENDGRID",

          reconciliationStatus: "PENDING",

          deliveryAttemptToken: "attempt-1",
        });

      prisma.emailOutbox.findUnique
        .mockResolvedValue(null);

      await service.reconcileEvents();

      expect(
        prisma.emailProviderEvent.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reconciliationStatus: "NEEDS_REVIEW",
          }),
        }),
      );
    },
  );

  // ==========================================
  // TEST 3: RECIPIENT HASH MISMATCH
  // ==========================================

  it(
    "requires review when recipient hashes differ",
    async () => {
      prisma.emailProviderEvent.findUnique
        .mockResolvedValue({
          id: "event-1",

          provider: "SENDGRID",

          reconciliationStatus: "PENDING",

          deliveryAttemptToken: "attempt-1",

          recipientHash: "expected-hash",
        });

      prisma.emailOutbox.findUnique
        .mockResolvedValue({
          id: "job-1",

          notificationId: "notification-1",

          recipientEmailHash: "different-hash",
        });

      await service.reconcileEvents();

      expect(
        prisma.emailProviderEvent.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reconciliationStatus: "NEEDS_REVIEW",
          }),
        }),
      );
    },
  );

  // ==========================================
  // TEST 4: ALREADY RECONCILED EVENT
  // ==========================================

  it(
    "ignores events already reconciled",
    async () => {
      prisma.emailProviderEvent.findUnique
        .mockResolvedValue({
          id: "event-1",

          provider: "SENDGRID",

          reconciliationStatus: "PROCESSED",
        });

      await service.reconcileEvents();

      expect(
        prisma.emailProviderEvent.updateMany,
      ).not.toHaveBeenCalled();

      expect(
        prisma.$transaction,
      ).not.toHaveBeenCalled();
    },
  );
});
