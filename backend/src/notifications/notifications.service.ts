import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import {
  NotificationType,
  Prisma,
} from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    title: string,
    message: string,
    type: NotificationType = NotificationType.NEW_INQUIRY,
    inquiryId?: string,
  ) {
    return this.prisma.notification.create({
      data: { userId, title, message, type, inquiryId },
    });
  }

  async notify(
    userId: string,
    title: string,
    message: string,
    type?: NotificationType,
    inquiryId?: string,
  ) {
    try {
      const notification = await this.create(userId, title, message, type, inquiryId);

      // Create email outbox entry if user has email updates enabled.
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { emailUpdatesEnabled: true },
      });

      if (user?.emailUpdatesEnabled) {
        try {
          await this.prisma.emailOutbox.create({
            data: { notificationId: notification.id },
          });
        } catch (error) {
          this.logger.error(
            `Failed to create email outbox entry for notification ${notification.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }

      return notification;
    } catch (error) {
      this.logger.error(
        `Failed to create notification for user ${userId}`,
        error instanceof Error ? error.stack : String(error),
      );
      return null;
    }
  }

  // Retrieve notifications for the authenticated user (paginated).
  async findAll(
    userId: string,
    pagination: { page?: number; limit?: number } = {},
  ) {
    const page = Math.max(1, pagination.page ?? 1);
    const limit = Math.min(100, Math.max(1, pagination.limit ?? 50));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        select: {
          id: true,
          type: true,
          title: true,
          message: true,
          inquiryId: true,
          isRead: true,
          createdAt: true,
          readAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip,
      }),
      this.prisma.notification.count({ where: { userId } }),
    ]);

    return {
      items,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Count unread notifications.
  async unreadCount(userId: string) {
    return this.prisma.notification.count({
      where: { userId, isRead: false },
    });
  }

  // Mark a notification as read (idempotent: already-read is a successful no-op).
  async markAsRead(id: string, userId: string) {
    const updated = await this.prisma.notification.updateMany({
      where: { id, userId, isRead: false },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    if (updated.count === 1) {
      return { id, isRead: true, readAt: new Date() };
    }

    // Either already read or does not belong to this user.
    const existing = await this.prisma.notification.findFirst({
      where: { id, userId },
      select: { id: true, isRead: true },
    });

    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    // Already read — treat as successful no-op.
    return { id: existing.id, isRead: existing.isRead };
  }

  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });

    return { updated: result.count };
  }

  async getEmailPreferences(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        emailUpdatesEnabled: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      emailUpdatesEnabled: user.emailUpdatesEnabled,
    };
  }

  async updateEmailPreferences(
    userId: string,
    enabled: boolean,
  ) {
    const user = await this.prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        emailUpdatesEnabled: enabled,
      },
      select: {
        emailUpdatesEnabled: true,
      },
    });

    return user;
  }

  async getSmsPreferences(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },

      select: {
        smsNotificationsEnabled: true,
        phoneVerifiedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      smsNotificationsEnabled:
        user.smsNotificationsEnabled,

      phoneVerified:
        user.phoneVerifiedAt !== null,
    };
  }

  async updateSmsPreferences(
    userId: string,
    enabled: boolean,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },

      select: {
        phoneVerifiedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (enabled && !user.phoneVerifiedAt) {
      throw new BadRequestException(
        'Verify your phone number before enabling SMS',
      );
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },

      data: {
        smsNotificationsEnabled: enabled,
      },

      select: {
        smsNotificationsEnabled: true,
      },
    });

    return updated;
  }
}
