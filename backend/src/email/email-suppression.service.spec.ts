// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL SUPPRESSION SERVICE TESTS
// SPRINT 49 - STEP 12.18.8
// ==========================================

jest.mock("@nestjs/common", () => {
  const Injectable = () => () => {};
  return {
    Injectable,
    BadRequestException: class extends Error {},
    NotFoundException: class extends Error {},
  };
});

jest.mock("@nestjs/schedule", () => ({
  Interval: () => () => {},
}));

import {
  EmailSuppressionService,
} from "./email-suppression.service";

import {
  PrismaService,
} from "../prisma/prisma.service";

describe(
  "EmailSuppressionService",
  () => {
    let service: EmailSuppressionService;

    // ======================================
    // MOCK PRISMA DATABASE
    // ======================================

    const prisma = {
      emailSuppression: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
      },

      user: {
        findUnique: jest.fn(),
      },
    };

    // ======================================
    // RESET MOCKS BEFORE EACH TEST
    // ======================================

    beforeEach(() => {
      jest.clearAllMocks();

      service =
        new EmailSuppressionService(
          prisma as unknown as PrismaService,
        );
    });

    // ======================================
    // TEST 1: ADDRESS NOT SUPPRESSED
    // ======================================

    it(
      "allows an address without suppression",
      async () => {
        prisma.emailSuppression.findUnique
          .mockResolvedValue(null);

        const result =
          await service.isSuppressed(
            "user-1",
            "test@example.com",
          );

        expect(result).toBe(false);
      },
    );

    // ======================================
    // TEST 2: ADDRESS SUPPRESSED
    // ======================================

    it(
      "detects a suppressed address",
      async () => {
        prisma.emailSuppression.findUnique
          .mockResolvedValue({
            id: "suppression-1",
          });

        const result =
          await service.isSuppressed(
            "user-1",
            "test@example.com",
          );

        expect(result).toBe(true);
      },
    );

    // ======================================
    // TEST 3: INVALID EMAIL ADDRESS
    // ======================================

    it(
      "rejects an invalid email",
      async () => {
        await expect(
          service.isSuppressed(
            "user-1",
            "invalid-email",
          ),
        ).rejects.toThrow();
      },
    );

    // ======================================
    // TEST 4: CONFIRMED HARD BOUNCE
    // ======================================

    it(
      "records a confirmed hard bounce",
      async () => {
        prisma.user.findUnique.mockResolvedValue({
          id: "user-1",
          email: "test@example.com",
        });

        prisma.emailSuppression.upsert
          .mockResolvedValue({
            id: "suppression-1",
            reason: "HARD_BOUNCE",
            createdAt: new Date(),
          });

        const result =
          await service.suppressAddress(
            "user-1",
            "test@example.com",
            "HARD_BOUNCE",
          );

        expect(result.suppressed).toBe(true);

        expect(result.reason).toBe(
          "HARD_BOUNCE",
        );

        expect(
          prisma.emailSuppression.upsert,
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              userId_email: {
                userId: "user-1",
                email: "test@example.com",
              },
            },
          }),
        );
      },
    );

    // ======================================
    // TEST 5: WRONG ACCOUNT EMAIL
    // ======================================

    it(
      "rejects an email belonging to another address",
      async () => {
        prisma.user.findUnique.mockResolvedValue({
          id: "user-1",
          email: "correct@example.com",
        });

        await expect(
          service.suppressAddress(
            "user-1",
            "different@example.com",
            "HARD_BOUNCE",
          ),
        ).rejects.toThrow();

        expect(
          prisma.emailSuppression.upsert,
        ).not.toHaveBeenCalled();
      },
    );
  },
);
