import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";

import twilio from "twilio";

import { PrismaService } from "../prisma/prisma.service";

import {
  normalizeTanzaniaPhone,
} from "../sms/phone.utils";

@Injectable()
export class PhoneVerificationService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  // ==========================================
  // STEP 1: CONFIGURE TWILIO VERIFY
  // ==========================================

  private getTwilioClient() {
    const accountSid =
      process.env.TWILIO_ACCOUNT_SID;

    const authToken =
      process.env.TWILIO_AUTH_TOKEN;

    const serviceSid =
      process.env.TWILIO_VERIFY_SERVICE_SID;

    if (
      process.env.PHONE_VERIFICATION_ENABLED !== "true" ||
      !accountSid ||
      !authToken ||
      !serviceSid
    ) {
      throw new ServiceUnavailableException(
        "Phone verification is unavailable",
      );
    }

    return {
      client: twilio(accountSid, authToken),
      serviceSid,
    };
  }

  // ==========================================
  // STEP 2: GET VERIFICATION STATUS
  // ==========================================

  async getStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },

      select: {
        phone: true,
        phoneVerifiedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException(
        "User not found",
      );
    }

    return {
      hasPhone: Boolean(user.phone),

      verified:
        Boolean(user.phone) &&
        user.phoneVerifiedAt !== null,
    };
  }

  // ==========================================
  // STEP 3: START PHONE VERIFICATION
  // ==========================================

  async start(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },

      select: {
        phone: true,
        phoneVerifiedAt: true,
        phoneOtpLastSentAt: true,
        accountStatus: true,
      },
    });

    // Check account eligibility

    if (
      !user ||
      user.accountStatus !== "ACTIVE"
    ) {
      throw new BadRequestException(
        "Account is not eligible",
      );
    }

    // Confirm phone number exists

    if (!user.phone) {
      throw new BadRequestException(
        "Add a phone number to your account first",
      );
    }

    // Prevent duplicate verification

    if (user.phoneVerifiedAt) {
      throw new ConflictException(
        "Your phone number is already verified",
      );
    }

    // Normalize Tanzania phone number

    const phone = normalizeTanzaniaPhone(
      user.phone,
    );

    if (!phone) {
      throw new BadRequestException(
        "Invalid Tanzania mobile phone number",
      );
    }

    // Initialize Twilio

    const { client, serviceSid } =
      this.getTwilioClient();

    // ==========================================
    // APPLY OTP RESEND COOLDOWN
    // ==========================================

    const now = new Date();

    const cutoff = new Date(
      now.getTime() - 60_000,
    );

    const updated = await this.prisma.user.updateMany({
      where: {
        id: userId,
        phone: user.phone,
        accountStatus: "ACTIVE",
        phoneVerifiedAt: null,

        OR: [
          {
            phoneOtpLastSentAt: null,
          },
          {
            phoneOtpLastSentAt: {
              lte: cutoff,
            },
          },
        ],
      },

      data: {
        phoneOtpLastSentAt: now,
        phoneOtpAttempts: 0,
      },
    });

    if (updated.count !== 1) {
      throw new HttpException(
        "Verification was requested recently",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // ==========================================
    // REQUEST OTP FROM TWILIO
    // ==========================================

    try {
      const verification =
        await client.verify.v2
          .services(serviceSid)
          .verifications.create({
            to: phone,
            channel: "sms",
          });

      if (verification.status !== "pending") {
        throw new Error(
          "Unexpected verification response",
        );
      }

      return {
        message: "Verification request accepted",
      };
    } catch {
      throw new ServiceUnavailableException(
        "Unable to start phone verification",
      );
    }
  }

  // ==========================================
  // STEP 4: CHECK SUBMITTED OTP
  // ==========================================

  async check(
    userId: string,
    code: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },

      select: {
        phone: true,
        accountStatus: true,
        phoneVerifiedAt: true,
        phoneOtpLastSentAt: true,
        phoneOtpAttempts: true,
      },
    });

    // Check account eligibility

    if (
      !user ||
      user.accountStatus !== "ACTIVE" ||
      !user.phone
    ) {
      throw new BadRequestException(
        "Account is not eligible",
      );
    }

    // Prevent repeated verification

    if (user.phoneVerifiedAt) {
      throw new ConflictException(
        "Phone is already verified",
      );
    }

    // Normalize registered phone

    const phone = normalizeTanzaniaPhone(
      user.phone,
    );

    if (
      !phone ||
      !user.phoneOtpLastSentAt
    ) {
      throw new BadRequestException(
        "Start phone verification first",
      );
    }

    // ==========================================
    // VALIDATE OTP FORMAT
    // ==========================================

    if (!/^\d{4,10}$/.test(code)) {
      throw new BadRequestException(
        "Invalid verification code format",
      );
    }

    const { client, serviceSid } =
      this.getTwilioClient();

    // ==========================================
    // RESERVE VERIFICATION ATTEMPT
    // ==========================================

    const attempt = await this.prisma.user.updateMany({
      where: {
        id: userId,
        phone: user.phone,
        phoneVerifiedAt: null,
        accountStatus: "ACTIVE",
        phoneOtpLastSentAt: user.phoneOtpLastSentAt,

        phoneOtpAttempts: {
          lt: 5,
        },
      },

      data: {
        phoneOtpAttempts: {
          increment: 1,
        },
      },
    });

    if (attempt.count !== 1) {
      throw new HttpException(
        "Verification attempt limit reached",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // ==========================================
    // VERIFY OTP WITH TWILIO
    // ==========================================

    let approved = false;

    try {
      const result = await client.verify.v2
        .services(serviceSid)
        .verificationChecks.create({
          to: phone,
          code,
        });

      approved =
        result.status === "approved";
    } catch {
      throw new BadRequestException(
        "Invalid or expired verification code",
      );
    }

    if (!approved) {
      throw new BadRequestException(
        "Invalid or expired verification code",
      );
    }

    // ==========================================
    // STEP 5: SAVE SUCCESSFUL VERIFICATION
    // ==========================================

    const completed = await this.prisma.user.updateMany({
      where: {
        id: userId,
        phone: user.phone,
        phoneVerifiedAt: null,
        phoneOtpLastSentAt: user.phoneOtpLastSentAt,
        accountStatus: "ACTIVE",
      },

      data: {
        phoneVerifiedAt: new Date(),
      },
    });

    if (completed.count !== 1) {
      throw new ConflictException(
        "Phone information changed during verification",
      );
    }

    // ==========================================
    // STEP 6: RETURN SUCCESS RESPONSE
    // ==========================================

    return {
      verified: true,

      message:
        "Phone number verified successfully",
    };
  }
}