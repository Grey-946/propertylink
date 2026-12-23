import { Body, Controller, Post } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

@Controller('sms/webhooks')
export class SmsWebhookController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('status')
  async handleStatus(@Body() body: any) {
    const messageSid = body?.MessageSid;
    const status = body?.MessageStatus;

    if (!messageSid) {
      return { ok: false };
    }

    const mapped =
      status === 'delivered'
        ? 'DELIVERED'
        : status === 'failed' || status === 'undelivered'
          ? 'FAILED'
          : null;

    if (!mapped) {
      return { ok: true };
    }

    await this.prisma.smsOutbox.updateMany({
      where: { providerMessageId: messageSid },
      data: {
        status: mapped as any,
        deliveredAt:
          mapped === 'DELIVERED' ? new Date() : undefined,
        lastError:
          mapped === 'FAILED'
            ? body?.ErrorMessage || 'Delivery failed'
            : null,
      },
    });

    return { ok: true };
  }
}