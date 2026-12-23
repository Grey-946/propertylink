// ==========================================
// PROPERTYLINK TANZANIA
// SENDGRID EVENT WEBHOOK CONTROLLER
// SPRINT 49 - STEP 12.19.5
// ==========================================

import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";

import {
  RawBodyRequest,
} from "@nestjs/common";

import {
  Request,
} from "express";

import {
  SendGridWebhookService,
} from "./sendgrid-webhook.service";

// ==========================================
// PROPERTYLINK SENDGRID WEBHOOK CONTROLLER
// ==========================================

@Controller("webhooks/email/sendgrid")
export class SendGridWebhookController {
  constructor(
    private readonly webhookService:
      SendGridWebhookService,
  ) {}

  // ==========================================
  // RECEIVE SIGNED PROVIDER EVENTS
  // ==========================================

  @Post()
  @HttpCode(200)
  async receiveEvents(
    @Req()
    request: RawBodyRequest<Request>,

    @Headers(
      "x-twilio-email-event-webhook-signature",
    )
    signature?: string,

    @Headers(
      "x-twilio-email-event-webhook-timestamp",
    )
    timestamp?: string,
  ) {
    if (!request.rawBody) {
      throw new UnauthorizedException(
        "Missing raw request body",
      );
    }

    return this.webhookService.processWebhook(
      request.rawBody,
      signature,
      timestamp,
    );
  }
}
