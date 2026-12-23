import { Module } from "@nestjs/common";

import { EmailService } from "./email.service";

import {
  EmailWorkerService,
} from "./email-worker.service";

import {
  EmailMonitorService,
} from "./email-monitor.service";

import {
  EmailDeliveryMonitorService,
} from "./email-delivery-monitor.service";

import {
  EmailOperationsService,
} from "./email-operations.service";

import {
  EmailReadinessService,
} from "./email-readiness.service";

import {
  EmailSuppressionService,
} from "./email-suppression.service";

import {
  EmailCorrelationService,
} from "./email-correlation.service";

import {
  EmailReconciliationService,
} from "./email-reconciliation.service";

import {
  EmailAdminService,
} from "./email-admin.service";

import {
  EmailAdminController,
} from "./email-admin.controller";

import {
  EmailPreferencesService,
} from "./email-preferences.service";

import {
  EmailPreferencesController,
} from "./email-preferences.controller";

import {
  SendGridWebhookController,
} from "./webhooks/sendgrid-webhook.controller";

import {
  SendGridWebhookService,
} from "./webhooks/sendgrid-webhook.service";

@Module({
  controllers: [
    EmailAdminController,
    EmailPreferencesController,
    SendGridWebhookController,
  ],

  providers: [
    EmailService,
    EmailWorkerService,
    EmailMonitorService,
    EmailDeliveryMonitorService,
    EmailOperationsService,
    EmailReadinessService,
    EmailSuppressionService,
    EmailCorrelationService,
    EmailReconciliationService,
    SendGridWebhookService,
    EmailAdminService,
    EmailPreferencesService,
  ],

  exports: [
    EmailService,
    EmailPreferencesService,
    EmailSuppressionService,
    EmailCorrelationService,
    SendGridWebhookService,
  ],
})
export class EmailModule {}
