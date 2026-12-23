jest.mock("../prisma/prisma.service", () => ({
  PrismaService: class {
    constructor() {}
  },
}));

jest.mock("../sessions/sessions.service", () => ({
  SessionsService: class {
    constructor() {}
  },
}));

jest.mock("../mail/mail.service", () => ({
  MailService: class {
    constructor() {}
  },
}));

jest.mock("../notifications/notifications.service", () => ({
  NotificationsService: class {
    constructor() {}
  },
}));

jest.mock("../audit/audit.service", () => ({
  AuditService: class {
    constructor() {}
  },
}));

jest.mock("../payments/subscriptions.service", () => ({
  SubscriptionsService: class {
    constructor() {}
  },
}));

jest.mock("@nestjs/common", () => {
  class HttpException extends Error {
    constructor(message?: string) {
      super(message);
      this.name = new.target.name;
    }
  }
  const make = (name: string) =>
    class extends HttpException {
      constructor(message?: string) {
        super(message);
        this.name = name;
      }
    };

  const Injectable = () => () => {};
  const Logger = class {
    log() {}
    error() {}
    warn() {}
    debug() {}
    verbose() {}
  };

  return {
    Injectable,
    Logger,
    HttpException,
    BadRequestException: make("BadRequestException"),
    UnauthorizedException: make("UnauthorizedException"),
    ForbiddenException: make("ForbiddenException"),
    NotFoundException: make("NotFoundException"),
    ConflictException: make("ConflictException"),
  };
});

jest.mock("@nestjs/config", () => ({
  ConfigService: class {
    getOrThrow() {
      return "unit-test-secret-that-is-long-enough";
    }
  },
}));

jest.mock("@nestjs/jwt", () => ({
  JwtService: class {
    signAsync() {
      return Promise.resolve("access-token");
    }
  },
}));

import {
  ConflictException,
  UnauthorizedException,
} from "@nestjs/common";

import { AuthService } from "./auth.service";

describe("AuthService.googleLogin account linking", () => {
  const buildService = (opts: {
    findUnique?: jest.Mock;
    create?: jest.Mock;
    update?: jest.Mock;
  }) => {
    const prisma = {
      user: {
        findUnique: opts.findUnique ?? jest.fn(),
        create: opts.create ?? jest.fn(),
        update: opts.update ?? jest.fn(),
      },
    };
    const sessionsService = {
      createSession: jest
        .fn()
        .mockResolvedValue({ sessionId: "sess-1", refreshToken: "sess-1.secret" }),
    };
    const subscriptions = {
      ensureFreeSubscription: jest.fn().mockResolvedValue(undefined),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };

    const service = new AuthService(
      prisma as any,
      { signAsync: jest.fn().mockResolvedValue("access-token") } as any,
      {} as any,
      sessionsService as any,
      {} as any,
      {} as any,
      audit as any,
      subscriptions as any,
    );

    return { service, prisma, sessionsService, subscriptions, audit };
  };

  const profile = (over: Record<string, unknown> = {}) => ({
    googleId: "g1",
    email: "v@example.com",
    emailVerified: true,
    ...over,
  });

  it("creates a new account when the email and googleId are unknown", async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const create = jest.fn().mockResolvedValue({ id: "new-1" });
    const { service } = buildService({ findUnique, create });

    const result = await service.googleLogin(profile());

    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data.email).toBe("v@example.com");
    expect(data.googleId).toBe("g1");
    expect(data.emailVerified).toBe(true);
    expect(result.accessToken).toBe("access-token");
    expect(result.refreshToken).toBe("sess-1.secret");
  });

  it("links a Google identity to a verified password account by email", async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce(null) // by googleId: not found
      .mockResolvedValueOnce({
        id: "u1",
        email: "v@example.com",
        googleId: null,
        emailVerified: true,
      }); // by email: verified, no google link
    const update = jest.fn().mockResolvedValue({ id: "u1", googleId: "g1" });
    const { service, prisma } = buildService({ findUnique, update });

    await service.googleLogin(profile());

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { googleId: "g1" },
    });
    // Must not re-verify or otherwise alter other fields.
    expect(update.mock.calls[0][0].data).toEqual({ googleId: "g1" });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("rejects linking when the existing account is unverified (pre-registration takeover)", async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce(null) // by googleId
      .mockResolvedValueOnce({
        id: "u2",
        email: "v@example.com",
        googleId: null,
        emailVerified: false,
      }); // by email: unverified password account
    const update = jest.fn();
    const create = jest.fn();
    const { service } = buildService({ findUnique, update, create });

    await expect(service.googleLogin(profile())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    // Must NOT link, must NOT auto-verify, must NOT create.
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects when the email is linked to a different Google account", async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce(null) // by googleId g1: not found
      .mockResolvedValueOnce({
        id: "u3",
        email: "v@example.com",
        googleId: "g-other",
        emailVerified: true,
      }); // by email: linked to a different google
    const update = jest.fn();
    const { service } = buildService({ findUnique, update });

    await expect(service.googleLogin(profile())).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(update).not.toHaveBeenCalled();
  });

  it("signs in an existing account matched by googleId without touching email", async () => {
    const findUnique = jest.fn().mockResolvedValue({
      id: "u4",
      email: "v@example.com",
      googleId: "g1",
      emailVerified: true,
    });
    const update = jest.fn();
    const create = jest.fn();
    const { service } = buildService({ findUnique, update, create });

    await service.googleLogin(profile());

    expect(findUnique).toHaveBeenCalledWith({ where: { googleId: "g1" } });
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});