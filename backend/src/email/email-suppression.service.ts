import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  EmailSuppressionReason,
} from "@prisma/client";

import {
  PrismaService,
} from "../prisma/prisma.service";

@Injectable()
export class EmailSuppressionService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // STEP 1: NORMALIZE EMAIL ADDRESS
  // ==========================================

  private normalizeEmail(
    email: string,
  ): string {
    if (typeof email !== "string") {
      throw new BadRequestException(
        "Invalid email address",
      );
    }

    const normalized =
      email.trim().toLowerCase();

    if (
      normalized.length > 254 ||
      normalized.length < 3 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalized,
      )
    ) {
      throw new BadRequestException(
        "Invalid email address",
      );
    }

    return normalized;
  }

  // ==========================================
  // STEP 2: CHECK SUPPRESSION STATUS
  // ==========================================

  async isSuppressed(
    userId: string,
    email: string,
  ): Promise<boolean> {
    const normalized =
      this.normalizeEmail(email);

    const suppression =
      await this.prisma.emailSuppression.findUnique({
        where: {
          userId_email: {
            userId,
            email: normalized,
          },
        },

        select: {
          id: true,
        },
      });

    return Boolean(suppression);
  }

  // ==========================================
  // STEP 3: SUPPRESS VERIFIED FAILURE
  // ==========================================

  async suppressAddress(
    userId: string,
    email: string,
    reason: EmailSuppressionReason,
  ) {
    const normalized =
      this.normalizeEmail(email);

    if (
      reason !== "HARD_BOUNCE" &&
      reason !== "COMPLAINT"
    ) {
      throw new BadRequestException(
        "Invalid suppression reason",
      );
    }

    // Confirm the email currently belongs
    // to the specified PropertyLink user.

    const user =
      await this.prisma.user.findUnique({
        where: {
          id: userId,
        },

        select: {
          id: true,
          email: true,
        },
      });

    if (!user) {
      throw new NotFoundException(
        "User not found",
      );
    }

    if (
      !user.email ||
      this.normalizeEmail(user.email) !==
        normalized
    ) {
      throw new BadRequestException(
        "Email does not match the account",
      );
    }

    const suppression =
      await this.prisma.emailSuppression.upsert({
        where: {
          userId_email: {
            userId,
            email: normalized,
          },
        },

        create: {
          userId,
          email: normalized,
          reason,
        },

        update: {
          reason:
            reason === "COMPLAINT"
              ? "COMPLAINT"
              : undefined,
        },

        select: {
          id: true,
          reason: true,
          createdAt: true,
        },
      });

    return {
      suppressed: true,
      reason: suppression.reason,
      createdAt: suppression.createdAt,
    };
  }
}
