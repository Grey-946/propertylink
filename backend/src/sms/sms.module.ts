import { Module } from '@nestjs/common';

import { SmsService } from './sms.service';
import { SmsWorkerService } from './sms-worker.service';
import { SmsWebhookController } from './sms-webhook.controller';

@Module({
  controllers: [SmsWebhookController],
  providers: [SmsService, SmsWorkerService],
  exports: [SmsService],
})
export class SmsModule {}