import {
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";

import nodemailer, {
  type Transporter,
} from "nodemailer";

import {
  EmailTemplate,
  generalNotificationEmail,
} from "./templates/email-templates";

@Injectable()
export class EmailService {
  private transporter: Transporter | null = null;

  // ==========================================
  // SMTP CONFIGURATION
  // ==========================================

  private getTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    const host = process.env.SMTP_HOST;

    const port = Number(
      process.env.SMTP_PORT,
    );

    const username =
      process.env.SMTP_USER;

    const password =
      process.env.SMTP_PASSWORD;

    const secure =
      process.env.SMTP_SECURE === "true";

    if (
      !host ||
      !username ||
      !password ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      throw new ServiceUnavailableException(
        "SMTP configuration is invalid",
      );
    }

    this.transporter =
      nodemailer.createTransport({
        host,
        port,
        secure,

        requireTLS: !secure,

        auth: {
          user: username,
          pass: password,
        },

        disableFileAccess: true,
        disableUrlAccess: true,
      });

    return this.transporter;
  }

  // ==========================================
  // SEND STRUCTURED EMAIL TEMPLATE
  // ==========================================

  async sendTemplateEmail(
    to: string,
    template: EmailTemplate,
    attemptToken?: string,
  ) {
    if (
      process.env.EMAIL_DELIVERY_ENABLED !==
      "true"
    ) {
      throw new ServiceUnavailableException(
        "Email delivery is disabled",
      );
    }

    const sender =
      process.env.EMAIL_FROM;

    if (!sender) {
      throw new ServiceUnavailableException(
        "Sender email is not configured",
      );
    }

    const sendGridEnabled =
      process.env.EMAIL_PROVIDER === "SENDGRID";

    if (
      sendGridEnabled &&
      !attemptToken
    ) {
      throw new ServiceUnavailableException(
        "Delivery attempt token required",
      );
    }

    const transporter =
      this.getTransporter();

    const result =
      await transporter.sendMail({
        from: sender,

        to,

        subject: template.subject,

        text: template.text,

        html: template.html,

        headers:
          sendGridEnabled && attemptToken
            ? {
                "X-SMTPAPI": JSON.stringify({
                  unique_args: {
                    pl_attempt: attemptToken,
                  },
                }),
              }
            : undefined,
      });

    return {
      messageId: result.messageId,
      accepted: result.accepted,
      rejected: result.rejected,
    };
  }

  // ==========================================
  // COMPATIBILITY WITH EXISTING EMAIL WORKER
  // ==========================================

  async sendNotificationEmail(
    to: string,
    subject: string,
    message: string,
    attemptToken?: string,
  ) {
    const template =
      generalNotificationEmail(
        subject,
        message,
      );

    return this.sendTemplateEmail(
      to,
      template,
      attemptToken,
    );
  }
}
