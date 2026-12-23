// ==========================================
// PROPERTYLINK EMAIL PRODUCTION READINESS TESTS
// SPRINT 49 - STEP 12.23.5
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

import {
  EmailReadinessService,
} from "./email-readiness.service";

import {
  PrismaService,
} from "../prisma/prisma.service";

describe("EmailReadinessService", () => {
  let service: EmailReadinessService;

  const prisma = {
    $queryRaw: jest.fn(),

    emailOutbox: {
      count: jest.fn(),
    },

    emailProviderEvent: {
      count: jest.fn(),
    },
  };

  const originalEnv = {
    SMTP_HOST: process.env.SMTP_HOST,

    SMTP_PORT: process.env.SMTP_PORT,

    SMTP_SECURE: process.env.SMTP_SECURE,

    SMTP_USER: process.env.SMTP_USER,

    SMTP_PASSWORD: process.env.SMTP_PASSWORD,

    EMAIL_FROM: process.env.EMAIL_FROM,

    FRONTEND_URL: process.env.FRONTEND_URL,

    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,

    SENDGRID_WEBHOOK_ENABLED:
      process.env.SENDGRID_WEBHOOK_ENABLED,

    SENDGRID_WEBHOOK_PUBLIC_KEY:
      process.env.SENDGRID_WEBHOOK_PUBLIC_KEY,

    EMAIL_EVENT_HASH_SECRET:
      process.env.EMAIL_EVENT_HASH_SECRET,
  };

  // ==========================================
  // PREPARE TEST ENVIRONMENT
  // ==========================================

  beforeEach(() => {
    jest.clearAllMocks();

    process.env.SMTP_HOST =
      "smtp.example.com";

    process.env.SMTP_PORT =
      "587";

    process.env.SMTP_SECURE =
      "false";

    process.env.SMTP_USER =
      "test-user";

    process.env.SMTP_PASSWORD =
      "test-password";

    process.env.EMAIL_FROM =
      "test@example.com";

    process.env.FRONTEND_URL =
      "https://example.com";

    process.env.EMAIL_PROVIDER =
      "SENDGRID";

    process.env.SENDGRID_WEBHOOK_ENABLED =
      "true";

    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY =
      "test-public-key";

    process.env.EMAIL_EVENT_HASH_SECRET =
      "a".repeat(64);

    prisma.$queryRaw.mockResolvedValue([
      { result: 1 },
    ]);

    prisma.emailOutbox.count
      .mockResolvedValue(0);

    prisma.emailProviderEvent.count
      .mockResolvedValue(0);

    service = new EmailReadinessService(
      prisma as unknown as PrismaService,
    );
  });

  // ==========================================
  // RESTORE ENVIRONMENT VARIABLES
  // ==========================================

  afterAll(() => {
    for (
      const [key, value]
      of Object.entries(originalEnv)
    ) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  // ==========================================
  // TEST 1: PRELIMINARY CHECKS PASS
  // ==========================================

  it(
    "passes when preliminary checks succeed",
    async () => {
      const report =
        await service.checkReadiness();

      expect(report.ready).toBe(true);

      expect(report.problems).toEqual([]);
    },
  );

  // ==========================================
  // TEST 2: REQUIRED SMTP CONFIGURATION
  // ==========================================

  it(
    "rejects missing SMTP configuration",
    async () => {
      delete process.env.SMTP_HOST;

      const report =
        await service.checkReadiness();

      expect(report.ready).toBe(false);

      expect(report.problems).toContain(
        "SMTP_CONFIGURATION_INVALID",
      );
    },
  );

  // ==========================================
  // TEST 3: REQUIRE HTTPS FRONTEND
  // ==========================================

  it(
    "rejects an HTTP frontend URL",
    async () => {
      process.env.FRONTEND_URL =
        "http://example.com";

      const report =
        await service.checkReadiness();

      expect(report.problems).toContain(
        "FRONTEND_HTTPS_REQUIRED",
      );
    },
  );

  // ==========================================
  // TEST 4: MISSING WEBHOOK CONFIGURATION
  // ==========================================

  it(
    "detects disabled webhook integration",
    async () => {
      process.env.SENDGRID_WEBHOOK_ENABLED =
        "false";

      const report =
        await service.checkReadiness();

      expect(report.problems).toContain(
        "SENDGRID_WEBHOOK_NOT_CONFIGURED",
      );
    },
  );

  // ==========================================
  // TEST 5: INVALID HASH SECRET
  // ==========================================

  it(
    "detects an invalid hash secret",
    async () => {
      process.env.EMAIL_EVENT_HASH_SECRET =
        "short";

      const report =
        await service.checkReadiness();

      expect(report.problems).toContain(
        "EMAIL_HASH_SECRET_INVALID",
      );
    },
  );

  // ==========================================
  // TEST 6: DATABASE UNAVAILABLE
  // ==========================================

  it(
    "reports database connectivity failure",
    async () => {
      prisma.$queryRaw.mockRejectedValue(
        new Error("Database unavailable"),
      );

      const report =
        await service.checkReadiness();

      expect(report.ready).toBe(false);

      expect(report.problems).toContain(
        "EMAIL_DATABASE_UNAVAILABLE",
      );
    },
  );

  // ==========================================
  // TEST 7: UNRESOLVED EMAIL JOBS
  // ==========================================

  it(
    "detects unresolved delivery jobs",
    async () => {
      prisma.emailOutbox.count
        .mockResolvedValue(3);

      const report =
        await service.checkReadiness();

      expect(report.checks.unresolvedJobs).toBe(3);

      expect(report.problems).toContain(
        "EMAIL_JOBS_REQUIRE_REVIEW",
      );
    },
  );

  // ==========================================
  // TEST 8: UNRESOLVED PROVIDER EVENTS
  // ==========================================

  it(
    "detects unresolved provider events",
    async () => {
      prisma.emailProviderEvent.count
        .mockResolvedValue(2);

      const report =
        await service.checkReadiness();

      expect(
        report.checks.unresolvedEvents,
      ).toBe(2);

      expect(report.problems).toContain(
        "EMAIL_EVENTS_REQUIRE_REVIEW",
      );
    },
  );
});
