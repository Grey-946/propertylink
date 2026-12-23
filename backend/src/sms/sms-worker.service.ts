import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { PrismaService } from '../prisma/prisma.service';

import { SmsService } from './sms.service';

import { normalizeTanzaniaPhone } from './phone.utils';

@Injectable()
export class SmsWorkerService {
  private readonly logger = new Logger(
    SmsWorkerService.name,
  );

  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly smsService: SmsService,
  ) {}

  @Interval(30000)
  async processQueue() {
    if (
      this.running ||
      process.env.SMS_DELIVERY_ENABLED !== 'true'
    ) {
      return;
    }

    this.running = true;

    try {
      // Recover stuck SENDING jobs whose lock expired
      await this.prisma.smsOutbox.updateMany({
        where: {
          status: 'SENDING',
          lockedUntil: { lt: new Date() },
        },
        data: {
          status: 'PENDING',
          lockedUntil: null,
        },
      });

      const now = new Date();

      const jobs =
        await this.prisma.smsOutbox.findMany({
          where: {
            status: 'PENDING',

            attempts: {
              lt: 5,
            },

            nextAttemptAt: {
              lte: now,
            },
          },

          orderBy: {
            createdAt: 'asc',
          },

          take: 10,
        });

      for (const job of jobs) {
        await this.processJob(job.id);
      }
    } finally {
      this.running = false;
    }
  }

  private async processJob(id: string) {
    const claimed =
      await this.prisma.smsOutbox.updateMany({
        where: {
          id,
          status: 'PENDING',
          attempts: { lt: 5 },
          nextAttemptAt: { lte: new Date() },
        },

        data: {
          status: 'SENDING',
          attempts: { increment: 1 },
          lockedUntil: new Date(
            Date.now() + 120000,
          ),
        },
      });

    if (claimed.count !== 1) {
      return;
    }

    const job = await this.prisma.smsOutbox.findUnique({
      where: { id },
    });

    if (!job) return;

    try {
      const notification =
        await this.prisma.notification.findUnique({
          where: {
            id: job.notificationId,
          },

          select: {
            type: true,
            user: {
              select: {
                phone: true,
                phoneVerifiedAt: true,
                smsNotificationsEnabled: true,
                accountStatus: true,
              },
            },
          },
        });

      const user = notification?.user;

      if (
        !user ||
        !user.smsNotificationsEnabled ||
        !user.phoneVerifiedAt ||
        user.accountStatus !== 'ACTIVE' ||
        !user.phone
      ) {
        await this.prisma.smsOutbox.update({
          where: { id },

          data: {
            status: 'SKIPPED',
            lockedUntil: null,
          },
        });

        return;
      }

      const phone = normalizeTanzaniaPhone(
        user.phone,
      );

      if (!phone) {
        await this.prisma.smsOutbox.update({
          where: { id },

          data: {
            status: 'SKIPPED',
            lockedUntil: null,
            lastError: 'Unsupported phone format',
          },
        });

        return;
      }

      const message =
        notification?.type === 'NEW_INQUIRY'
          ? 'PropertyLink: You have a new property inquiry. Sign in to view it.'
          : 'PropertyLink: An agent replied to your inquiry. Sign in to view it.';

      const result = await this.smsService.sendSms(
        phone,
        message,
      );

      await this.prisma.smsOutbox.update({
        where: { id },

        data: {
          status: 'SUBMITTED',
          providerMessageId:
            result.providerMessageId,
          submittedAt: new Date(),
          lockedUntil: null,
          lastError: null,
        },
      });
    } catch {
      const attempts = job.attempts;

      const exhausted = attempts >= 5;

      await this.prisma.smsOutbox.update({
        where: { id },

        data: {
          status: exhausted
            ? 'FAILED'
            : 'PENDING',

          lockedUntil: null,

          nextAttemptAt: new Date(
            Date.now() +
              Math.min(
                60,
                Math.pow(2, attempts),
              ) *
                60000,
          ),

          lastError: 'SMS submission failed',
        },
      });

      this.logger.warn(
        `SMS outbox job failed: ${id}`,
      );
    }
  }
}