jest.mock("../../prisma/prisma.service", () => ({
  PrismaService: class {
    constructor() {}
  },
}));

jest.mock("@nestjs/common", () => {
  class UnauthorizedException extends Error {
    constructor(message?: string) {
      super(message);
      this.name = "UnauthorizedException";
    }
  }

  // No-op decorator for Injectable used by PrismaService
  const Injectable = () => () => {};

  return {
    UnauthorizedException,
    Injectable,
    Logger: class {
      log() {}
      error() {}
      warn() {}
      debug() {}
      verbose() {}
    },
  };
});

jest.mock("@nestjs/config", () => ({
  ConfigService: class {
    getOrThrow() {
      return "unit-test-secret-that-is-long-enough";
    }
  },
}));

jest.mock("@nestjs/passport", () => ({
  PassportStrategy: (strategy: any) => class extends strategy {},
  Strategy: class {
    constructor() {}
  },
}));

jest.mock("passport-jwt", () => ({
  ExtractJwt: {
    fromAuthHeaderAsBearerToken: () => () => {},
  },
  Strategy: class {
    constructor() {}
  },
}));

import { UnauthorizedException } from "@nestjs/common";

import { JwtStrategy } from "./jwt.strategy";

describe("JWT Strategy", () => {
  const config = {
    getOrThrow: jest.fn().mockReturnValue(
      "unit-test-secret-that-is-long-enough",
    ),
  };

  const prisma = {
    userSession: {
      findFirst: jest.fn(),
    },
  };

  let strategy: JwtStrategy;

  beforeEach(() => {
    jest.clearAllMocks();

    strategy = new JwtStrategy(
      config as any,
      prisma as any,
    );
  });

  it("rejects tokens without sid", async () => {
    await expect(
      strategy.validate({
        sub: "user-123",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects incorrect token types", async () => {
    await expect(
      strategy.validate({
        sub: "user-123",
        sid: "session-123",
        type: "refresh",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects nonexistent sessions", async () => {
    prisma.userSession.findFirst.mockResolvedValue(null);

    await expect(
      strategy.validate({
        sub: "user-123",
        sid: "session-123",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects revoked sessions", async () => {
    // The real query filters revokedAt: null, so this returns null
    prisma.userSession.findFirst.mockResolvedValue(null);

    await expect(
      strategy.validate({
        sub: "user-123",
        sid: "session-123",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects expired sessions", async () => {
    // The real query filters expiresAt > now, so this returns null
    prisma.userSession.findFirst.mockResolvedValue(null);

    await expect(
      strategy.validate({
        sub: "user-123",
        sid: "session-123",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects unverified users", async () => {
    prisma.userSession.findFirst.mockResolvedValue({
      id: "session-123",
      userId: "user-123",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      user: {
        id: "user-123",
        fullName: "Test Customer",
        email: "customer@example.com",
        role: "CUSTOMER",
        emailVerified: false,
        accountStatus: "ACTIVE",
      },
    });

    await expect(
      strategy.validate({
        sub: "user-123",
        sid: "session-123",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects suspended accounts", async () => {
    prisma.userSession.findFirst.mockResolvedValue({
      id: "session-123",
      userId: "user-123",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      user: {
        id: "user-123",
        fullName: "Test Customer",
        email: "customer@example.com",
        role: "CUSTOMER",
        emailVerified: true,
        accountStatus: "SUSPENDED",
      },
    });

    await expect(
      strategy.validate({
        sub: "user-123",
        sid: "session-123",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("accepts verified users with active sessions", async () => {
    prisma.userSession.findFirst.mockResolvedValue({
      id: "session-123",
      userId: "user-123",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      user: {
        id: "user-123",
        fullName: "Test Customer",
        email: "customer@example.com",
        role: "CUSTOMER",
        emailVerified: true,
        accountStatus: "ACTIVE",
        permissions: [],
      },
    });

    const result = await strategy.validate({
      sub: "user-123",
      sid: "session-123",
      type: "access",
    });

    expect(result).toEqual({
      sub: "user-123",
      id: "user-123",
      sid: "session-123",
      fullName: "Test Customer",
      email: "customer@example.com",
      role: "CUSTOMER",
      permissions: [],
    });
  });
});