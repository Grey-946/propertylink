// ==========================================
// PROPERTYLINK EMAIL OPERATIONS TESTS
// SPRINT 49 - STEP 12.22.5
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
  EmailOperationsService,
} from "./email-operations.service";

import {
  PrismaService,
} from "../prisma/prisma.service";

describe("EmailOperationsService", () => {
  let service: EmailOperationsService;

  const prisma = {
    emailOutbox: {
      count: jest.fn(),
    },

    emailProviderEvent: {
      count: jest.fn(),
    },
  };

  const originalThreshold =
    process.env.EMAIL_PENDING_ALERT_MINUTES;

  // ==========================================
  // PREPARE TEST ENVIRONMENT
  // ==========================================

  beforeEach(() => {
    jest.resetAllMocks();

    process.env.EMAIL_PENDING_ALERT_MINUTES =
      "15";

    prisma.emailOutbox.count
      .mockResolvedValue(0);

    prisma.emailProviderEvent.count
      .mockResolvedValue(0);

    service = new EmailOperationsService(
      prisma as unknown as PrismaService,
    );
  });

  // ==========================================
  // RESTORE ENVIRONMENT VARIABLE
  // ==========================================

  afterAll(() => {
    if (originalThreshold === undefined) {
      delete process.env
        .EMAIL_PENDING_ALERT_MINUTES;
    } else {
      process.env.EMAIL_PENDING_ALERT_MINUTES =
        originalThreshold;
    }
  });

  // ==========================================
  // TEST 1: HEALTHY EMAIL SYSTEM
  // ==========================================

  it(
    "returns no alerts when counts are zero",
    async () => {
      const report =
        await service.getHealthReport();

      expect(report.alerts).toEqual([]);

      expect(report.delayedPending).toBe(0);

      expect(report.jobsNeedingReview).toBe(0);
    },
  );

  // ==========================================
  // TEST 2: DELAYED EMAIL JOB
  // ==========================================

  it(
    "detects delayed pending emails",
    async () => {
      prisma.emailOutbox.count
        .mockResolvedValueOnce(3);

      const report =
        await service.getHealthReport();

      expect(report.delayedPending).toBe(3);

      expect(report.alerts).toContain(
        "EMAIL_PENDING_DELAY",
      );
    },
  );

  // ==========================================
  // TEST 3: EXPIRED WORKER LEASE
  // ==========================================

  it(
    "detects expired sending leases",
    async () => {
      prisma.emailOutbox.count
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(2);

      const report =
        await service.getHealthReport();

      expect(report.expiredSending).toBe(2);

      expect(report.alerts).toContain(
        "EMAIL_EXPIRED_LEASE",
      );
    },
  );

  // ==========================================
  // TEST 4: FAILED EMAIL JOBS
  // ==========================================

  it(
    "detects failed email jobs",
    async () => {
      prisma.emailOutbox.count
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(4);

      const report =
        await service.getHealthReport();

      expect(report.failedJobs).toBe(4);

      expect(report.alerts).toContain(
        "EMAIL_FAILED_JOBS",
      );
    },
  );

  // ==========================================
  // TEST 5: OUTBOX NEEDS REVIEW
  // ==========================================

  it(
    "detects jobs requiring reconciliation",
    async () => {
      prisma.emailOutbox.count
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(2);

      const report =
        await service.getHealthReport();

      expect(report.jobsNeedingReview).toBe(2);

      expect(report.alerts).toContain(
        "EMAIL_JOBS_NEED_REVIEW",
      );
    },
  );

  // ==========================================
  // TEST 6: PROVIDER EVENT NEEDS REVIEW
  // ==========================================

  it(
    "detects provider events requiring review",
    async () => {
      prisma.emailProviderEvent.count
        .mockResolvedValue(5);

      const report =
        await service.getHealthReport();

      expect(report.eventsNeedingReview).toBe(5);

      expect(report.alerts).toContain(
        "EMAIL_EVENTS_NEED_REVIEW",
      );
    },
  );

  // ==========================================
  // TEST 7: INVALID THRESHOLD
  // ==========================================

  it(
    "handles invalid alert thresholds",
    async () => {
      process.env.EMAIL_PENDING_ALERT_MINUTES =
        "invalid";

      const report =
        await service.getHealthReport();

      expect(report.generatedAt).toBeTruthy();

      expect(
        prisma.emailOutbox.count,
      ).toHaveBeenCalled();
    },
  );
});
