import { Injectable, Logger } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly mailerService: MailerService) {}

  private appUrl() {
    return process.env.APP_URL ?? 'http://localhost:3000';
  }

  async sendVerificationEmail(email: string, token: string) {
    const url = `${this.appUrl()}/verify-email?token=${token}`;

    try {
      await this.mailerService.sendMail({
        to: email,
        subject: 'Verify your email',
        html: `
          <h2>Welcome to PropertyLink</h2>
          <p>Click below to verify your email address:</p>
          <a href="${url}">Verify Email</a>
        `,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send verification email to ${email}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async sendSavedSearchAlert(
    email: string,
    propertyTitle: string,
    propertyId: string,
  ) {
    const url = `${this.appUrl()}/properties/${propertyId}`;

    try {
      await this.mailerService.sendMail({
        to: email,
        subject: 'New property matches your saved search',
        html: `
          <h2>New listing on PropertyLink</h2>
          <p>A property matching your saved search was just published:</p>
          <p><strong>${propertyTitle}</strong></p>
          <a href="${url}">View property</a>
        `,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send saved-search alert to ${email}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async sendPasswordResetEmail(email: string, token: string) {
    const url = `${this.appUrl()}/reset-password?token=${token}`;

    try {
      await this.mailerService.sendMail({
        to: email,
        subject: 'Reset your PropertyLink password',
        html: `
          <h2>Password Reset</h2>
          <p>Click below to choose a new password. This link expires in 30 minutes:</p>
          <a href="${url}">Reset Password</a>
        `,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send password reset email to ${email}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
