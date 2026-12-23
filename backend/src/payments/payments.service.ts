import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Plan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { PLAN_PRICES_TZS } from './plans.constants';
import { SubscriptionsService } from './subscriptions.service';
import { CheckoutDto } from './dto/checkout.dto';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async checkout(userId: string, dto: CheckoutDto) {
    if (dto.plan === Plan.FREE) {
      throw new BadRequestException('The FREE plan does not require payment');
    }

    const provider = dto.provider?.trim() || 'manual';
    const amount = PLAN_PRICES_TZS[dto.plan];

    const payment = await this.prisma.payment.create({
      data: {
        userId,
        amount,
        provider,
        status: 'PENDING',
        plan: dto.plan,
      },
    });

    await this.audit.log(userId, 'PAYMENT_CREATED', 'Payment', payment.id, {
      plan: dto.plan,
      provider,
      amount,
    });

    return {
      ...payment,
      instructions: `Complete payment of TZS ${amount.toLocaleString()} via ${provider}, then contact support with your payment reference so an admin can confirm and activate your ${dto.plan} plan.`,
    };
  }

  async confirmPayment(paymentId: string, actorId: string) {
    const existing = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });

    if (!existing) {
      throw new NotFoundException('Payment not found');
    }

    if (existing.status === 'COMPLETED') {
      throw new BadRequestException('Payment already confirmed');
    }

    const plan = existing.plan ?? Plan.SILVER;

    const confirmed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'COMPLETED' },
      });

      const subscription = await this.subscriptions.activateSubscription(
        existing.userId,
        plan,
        paymentId,
        tx,
      );

      return { payment: updated, subscription };
    });

    await this.audit.log(actorId, 'PAYMENT_COMPLETED', 'Payment', paymentId, {
      userId: existing.userId,
      plan,
      amount: existing.amount,
      provider: existing.provider,
      subscriptionId: confirmed.subscription.id,
    });

    await this.notifications.notify(
      existing.userId,
      'Subscription activated',
      `Your ${plan} plan is now active until ${confirmed.subscription.expiresAt?.toDateString() ?? 'no expiry'}.`,
    );

    return confirmed.payment;
  }

  async listMine(userId: string) {
    return this.prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { subscription: true },
    });
  }

  async listAll(status?: string) {
    return this.prisma.payment.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { subscription: true },
    });
  }
}
