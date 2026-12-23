jest.mock("@nestjs/common", () => {
  const Injectable = () => () => {};
  return {
    Injectable,
    Logger: class {
      log() {}
      warn() {}
      error() {}
    },
    ServiceUnavailableException: class extends Error {},
  };
});

jest.mock("@nestjs/schedule", () => ({
  Interval: () => () => {},
}));

import { EmailWorkerService } from "./email-worker.service";
import { EmailService } from "./email.service";

import {
  EmailSuppressionService,
} from "./email-suppression.service";

import {
  EmailCorrelationService,
} from "./email-correlation.service";

import { PrismaService } from "../prisma/prisma.service";

describe("EmailWorkerService", () => {
  let worker: EmailWorkerService;

  let prisma: {
    emailOutbox: {
      updateMany: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
    };

    notification: {
      findUnique: jest.Mock;
    };
  };

  let emailService: {
    sendTemplateEmail: jest.Mock;
  };

  let emailSuppression: {
    isSuppressed: jest.Mock;
  };

  let emailCorrelation: {
    registerAttempt: jest.Mock;
  };

  const originalDeliveryEnabled =
    process.env.EMAIL_DELIVERY_ENABLED;

  const notification = {
    type: "NEW_INQUIRY",

    title: "New Property Inquiry",

    message:
      "A customer submitted a new property inquiry.",

    user: {
      id: "user-1",
      email: "agent@example.com",
      emailUpdatesEnabled: true,
      accountStatus: "ACTIVE",
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();

    process.env.EMAIL_DELIVERY_ENABLED = "true";

    prisma = {
      emailOutbox: {
        updateMany: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },

      notification: {
        findUnique: jest.fn(),
      },
    };

    emailService = {
      sendTemplateEmail: jest.fn(),
    };

    emailSuppression = {
      isSuppressed: jest.fn().mockResolvedValue(false),
    };

    emailCorrelation = {
      registerAttempt: jest.fn().mockResolvedValue({
        attemptToken: "test-attempt-token",
        recipientEmailHash: "test-hash",
      }),
    };

    // First update handles expired jobs.
    // Second update claims the pending job.
    // Third update records the final status.
    // Additional update calls handle SKIPPED / retry paths.

    prisma.emailOutbox.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 1 });

    prisma.emailOutbox.findMany.mockResolvedValue([
      {
        id: "test-job-1",
      },
    ]);

    prisma.emailOutbox.findUnique.mockResolvedValue({
      id: "test-job-1",
      status: "SENDING",
      claimToken: "test-claim-token",
      notificationId: "test-notification-1",
      attempts: 1,
    });

    prisma.emailOutbox.update.mockResolvedValue({ count: 1 });

    prisma.emailOutbox.findFirst.mockResolvedValue({
      notificationId: "test-notification-1",
    });

    prisma.notification.findUnique.mockResolvedValue({
      ...notification,
      user: { ...notification.user },
    });

    emailService.sendTemplateEmail.mockResolvedValue({
      messageId: "test-message-1",
      accepted: ["agent@example.com"],
      rejected: [],
    });

    worker = new EmailWorkerService(
      prisma as unknown as PrismaService,
      emailService as unknown as EmailService,
      emailSuppression as unknown as EmailSuppressionService,
      emailCorrelation as unknown as EmailCorrelationService,
    );
  });

  afterAll(() => {
    if (originalDeliveryEnabled === undefined) {
      delete process.env.EMAIL_DELIVERY_ENABLED;
    } else {
      process.env.EMAIL_DELIVERY_ENABLED =
        originalDeliveryEnabled;
    }
  });

  // ==========================================
  // TEST 1: SUCCESSFUL EMAIL SUBMISSION
  // ==========================================

  it("marks an accepted email as SENT", async () => {
    await worker.processQueue();

    expect(
      emailService.sendTemplateEmail,
    ).toHaveBeenCalledWith(
      "agent@example.com",

      expect.objectContaining({
        subject: "New Property Inquiry",

        html: expect.stringContaining(
          "PropertyLink",
        ),

        text: expect.stringContaining(
          "Hello Dalali",
        ),
      }),

      "test-attempt-token",
    );

    expect(
      prisma.emailOutbox.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "SENT",
          sentAt: expect.any(Date),
          claimToken: null,
        }),
      }),
    );
  });

  // ==========================================
  // TEST 2: USER DISABLED EMAIL NOTIFICATIONS
  // ==========================================

  it("skips delivery when email updates are disabled", async () => {
    prisma.notification.findUnique.mockResolvedValue({
      ...notification,

      user: {
        ...notification.user,
        emailUpdatesEnabled: false,
      },
    });

    await worker.processQueue();

    expect(
      emailService.sendTemplateEmail,
    ).not.toHaveBeenCalled();

    expect(
      prisma.emailOutbox.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "SKIPPED",
        }),
      }),
    );
  });

  // ==========================================
  // TEST 3: INACTIVE USER
  // ==========================================

  it("skips delivery for inactive accounts", async () => {
    prisma.notification.findUnique.mockResolvedValue({
      ...notification,

      user: {
        ...notification.user,
        accountStatus: "SUSPENDED",
      },
    });

    await worker.processQueue();

    expect(
      emailService.sendTemplateEmail,
    ).not.toHaveBeenCalled();

    expect(
      prisma.emailOutbox.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "SKIPPED",
        }),
      }),
    );
  });

  // ==========================================
  // TEST 3B: SUPPRESSED EMAIL ADDRESS
  // ==========================================

  it("skips delivery for suppressed email addresses", async () => {
    emailSuppression.isSuppressed.mockResolvedValue(true);

    await worker.processQueue();

    expect(
      emailSuppression.isSuppressed,
    ).toHaveBeenCalledWith(
      "user-1",
      "agent@example.com",
    );

    expect(
      emailService.sendTemplateEmail,
    ).not.toHaveBeenCalled();

    expect(
      prisma.emailOutbox.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "SKIPPED",
        }),
      }),
    );
  });

  // ==========================================
  // TEST 4: SMTP FAILURE
  // ==========================================

  it("flags uncertain delivery outcomes for review", async () => {
    emailService.sendTemplateEmail.mockRejectedValue(
      new Error("SMTP unavailable"),
    );

    await worker.processQueue();

    expect(
      prisma.emailOutbox.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "NEEDS_REVIEW",
        }),
      }),
    );
  });

  // ==========================================
  // TEST 5: COMPETING WORKER CLAIM
  // ==========================================

  it("does not send when the job claim fails", async () => {
    prisma.emailOutbox.updateMany
      .mockReset()
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 0 });

    await worker.processQueue();

    expect(
      emailService.sendTemplateEmail,
    ).not.toHaveBeenCalled();
  });

  // ==========================================
  // TEST 6: EMAIL DELIVERY DISABLED
  // ==========================================

  it("does not process emails when delivery is disabled", async () => {
    process.env.EMAIL_DELIVERY_ENABLED = "false";

    await worker.processQueue();

    expect(
      prisma.emailOutbox.findMany,
    ).not.toHaveBeenCalled();

    expect(
      emailService.sendTemplateEmail,
    ).not.toHaveBeenCalled();
  });

  // ==========================================
  // TEST 7: EXPIRED SENDING JOB
  // ==========================================

  it("flags expired SENDING jobs for reconciliation", async () => {
    prisma.emailOutbox.findMany.mockResolvedValue([]);

    await worker.processQueue();

    expect(
      prisma.emailOutbox.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "SENDING",
          lockedUntil: {
            lt: expect.any(Date),
          },
        }),

        data: expect.objectContaining({
          status: "NEEDS_REVIEW",
        }),
      }),
    );

    expect(
      emailService.sendTemplateEmail,
    ).not.toHaveBeenCalled();
  });
});
