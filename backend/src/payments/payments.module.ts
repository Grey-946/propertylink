import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [NotificationsModule, AuditModule],
  controllers: [PaymentsController, SubscriptionsController],
  providers: [PaymentsService, SubscriptionsService],
  exports: [PaymentsService, SubscriptionsService],
})
export class PaymentsModule {}
