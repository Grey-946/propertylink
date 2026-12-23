import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";

import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class EmailPreferencesService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // GET USER EMAIL PREFERENCES
  // ==========================================

  async getPreferences(
    userId: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException();
    }

    const user =
      await this.prisma.user.findUnique({
        where: {
          id: userId,
        },

        select: {
          id: true,
          emailUpdatesEnabled: true,
        },
      });

    if (!user) {
      throw new NotFoundException(
        "User not found",
      );
    }

    return {
      emailUpdatesEnabled:
        user.emailUpdatesEnabled,
    };
  }

  // ==========================================
  // UPDATE EMAIL PREFERENCES
  // ==========================================

  async updatePreferences(
    userId: string,
    enabled: boolean,
  ) {
    if (!userId) {
      throw new UnauthorizedException();
    }

    const result =
      await this.prisma.user.updateMany({
        where: {
          id: userId,
        },

        data: {
          emailUpdatesEnabled: enabled,
        },
      });

    if (result.count !== 1) {
      throw new NotFoundException(
        "User not found",
      );
    }

    return {
      emailUpdatesEnabled: enabled,

      message:
        "Email preferences updated successfully",
    };
  }
}
