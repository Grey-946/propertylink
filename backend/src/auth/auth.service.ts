import {
  randomUUID,
} from 'node:crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from '../sessions/sessions.service';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { SubscriptionsService } from '../payments/subscriptions.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import * as bcrypt from 'bcrypt';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly sessionsService: SessionsService,
    private readonly mailService: MailService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async register(dto: RegisterDto) {
    const userExists = await this.prisma.user.findUnique({
      where: {
        email: dto.email,
      },
    });

    if (userExists) {
      throw new BadRequestException('Email already exists');
    }

    const phoneExists = await this.prisma.user.findUnique({
      where: {
        phone: dto.phone,
      },
    });

    if (phoneExists) {
      throw new BadRequestException('Phone number already exists');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 12);
    const emailVerificationToken = randomUUID();

    const user = await this.prisma.user.create({
      data: {
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone,
        password: hashedPassword,
        emailVerificationToken,
        emailVerified: false,
      },
    });

    await this.mailService.sendVerificationEmail(
      user.email,
      emailVerificationToken,
    );

    await this.subscriptions.ensureFreeSubscription(user.id);
    await this.audit.log(user.id, 'USER_REGISTERED', 'User', user.id);

    const {
      password: _password,
      refreshToken: _refreshToken,
      emailVerificationToken: _emailToken,
      passwordResetToken: _resetToken,
      passwordResetExpires: _resetExpires,
      ...safeUser
    } = user;

    return {
      message:
        'Registration successful. Please check your email to verify your account.',
      user: safeUser,
    };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isVerified: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return user;
  }

  async validateUser(email: string, password: string): Promise<any> {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      return null;
    }

    // Account locked out after too many failed attempts.
    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      throw new UnauthorizedException(
        'Account is temporarily locked due to too many failed login attempts. Please try again later.',
      );
    }

    // Account suspension / deactivation.
    if (user.accountStatus !== 'ACTIVE') {
      throw new UnauthorizedException(
        'Account is not active. Please contact support.',
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      // Increment failed attempts; lock the account once the threshold is hit.
      const attempts = (user.failedLoginAttempts ?? 0) + 1;
      const lockUntil =
        attempts >= MAX_FAILED_LOGIN_ATTEMPTS
          ? new Date(Date.now() + LOCKOUT_DURATION_MS)
          : null;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockUntil,
        },
      });

      return null;
    }

    // Successful login: reset failed attempts and clear any lock.
    if (user.failedLoginAttempts > 0 || user.lockUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockUntil: null },
      });
    }

    const {
      password: _password,
      refreshToken: _refreshToken,
      emailVerificationToken: _emailToken,
      passwordResetToken: _resetToken,
      passwordResetExpires: _resetExpires,
      failedLoginAttempts: _failed,
      lockUntil: _lock,
      ...result
    } = user;
    return result;
  }

  async login(
    dto: LoginDto,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: {
        email: dto.email.trim().toLowerCase(),
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validPassword = await bcrypt.compare(dto.password, user.password);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!user.emailVerified) {
      throw new UnauthorizedException('Please verify your email address');
    }

    if (user.accountStatus !== 'ACTIVE') {
      throw new UnauthorizedException(
        'Account is not active. Please contact support.',
      );
    }

    await this.audit.log(user.id, 'LOGIN', 'User', user.id);

    const tokens = await this.createSession(
      user.id,
      userAgent,
      ipAddress,
    );

    return {
      ...tokens,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
      },
    };
  }

  async googleLogin(
    profile: {
      googleId?: string;
      email: string;
      emailVerified?: boolean;
      firstName?: string;
      lastName?: string;
      fullName?: string;
    },
    userAgent?: string,
    ipAddress?: string,
  ) {
    const email = profile.email.trim().toLowerCase();

    // 1. Match by Google ID first — same identity, always safe to sign in.
    if (profile.googleId) {
      const byGoogle = await this.prisma.user.findUnique({
        where: { googleId: profile.googleId },
      });
      if (byGoogle) {
        return this.completeGoogleLogin(byGoogle.id, profile, userAgent, ipAddress);
      }
    }

    // 2. Match by email.
    const byEmail = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!byEmail) {
      const fullName =
        profile.fullName ??
        [profile.firstName, profile.lastName].filter(Boolean).join(' ');

      const user = await this.prisma.user.create({
        data: {
          fullName: fullName.trim() ? fullName.trim() : email,
          email,
          phone: null,
          // Unknown random password: password login is effectively disabled
          // for OAuth-only accounts (never store an empty password).
          password: await bcrypt.hash(randomUUID(), 12),
          emailVerified: profile.emailVerified ?? true,
          googleId: profile.googleId ?? null,
        },
      });

      return this.completeGoogleLogin(user.id, profile, userAgent, ipAddress);
    }

    // 3. Existing account with this email. Never auto-link an account that is
    //    already tied to a different Google identity, and never auto-link or
    //    auto-verify an unverified password account: an attacker could have
    //    pre-registered this email, which would otherwise let them attach the
    //    victim's Google credential to their own account (linking takeover).
    if (profile.googleId && byEmail.googleId && byEmail.googleId !== profile.googleId) {
      throw new ConflictException(
        'This email is already linked to a different Google account.',
      );
    }

    if (!byEmail.googleId) {
      if (!byEmail.emailVerified) {
        throw new UnauthorizedException(
          'An account with this email already exists. Please sign in with your existing method or verify your email first.',
        );
      }

      // Email verified and no Google link: safe to attach this Google identity.
      const linked = await this.prisma.user.update({
        where: { id: byEmail.id },
        data: { googleId: profile.googleId ?? null },
      });

      return this.completeGoogleLogin(linked.id, profile, userAgent, ipAddress);
    }

    // Existing account already carries this googleId (fallback).
    return this.completeGoogleLogin(byEmail.id, profile, userAgent, ipAddress);
  }

  private async completeGoogleLogin(
    userId: string,
    profile: {
      googleId?: string;
      email: string;
      emailVerified?: boolean;
      firstName?: string;
      lastName?: string;
      fullName?: string;
    },
    userAgent?: string,
    ipAddress?: string,
  ) {
    await this.subscriptions.ensureFreeSubscription(userId);
    await this.audit.log(userId, 'LOGIN', 'User', userId, {
      provider: 'google',
    });

    return this.createSession(userId, userAgent, ipAddress);
  }

  private async issueAccessToken(
    userId: string,
    sessionId: string,
  ) {
    return this.jwtService.signAsync({
      sub: userId,
      sid: sessionId,
      type: 'access',
    });
  }

  async createSession(
    userId: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const session =
      await this.sessionsService.createSession(
        userId,
        userAgent,
        ipAddress,
      );

    const accessToken =
      await this.issueAccessToken(
        userId,
        session.sessionId,
      );

    return {
      accessToken,
      refreshToken: session.refreshToken,
    };
  }

  async refreshSession(refreshToken: string) {
    const session =
      await this.sessionsService.rotateSession(
        refreshToken,
      );

    return {
      accessToken: await this.issueAccessToken(
        session.userId,
        session.sessionId,
      ),
      refreshToken: session.refreshToken,
    };
  }

  async logoutSession(refreshToken: string) {
    if (refreshToken) {
      const [sessionId] = refreshToken.split('.');

      if (sessionId) {
        await this.sessionsService.revokeSession(sessionId);
      }
    }

    return {
      message: 'Logged out successfully',
    };
  }

  async logoutAllSessions(userId: string) {
    return this.sessionsService.revokeAllSessions(userId);
  }

  async logout(userId: string) {
    return this.logoutAllSessions(userId);
  }

  async verifyEmail(token: string) {
    if (!token) {
      throw new BadRequestException('Invalid token');
    }

    const user = await this.prisma.user.findFirst({
      where: { emailVerificationToken: token },
    });

    if (!user) {
      throw new BadRequestException('Invalid token');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerificationToken: null,
      },
    });

    await this.audit.log(user.id, 'EMAIL_VERIFIED', 'User', user.id);

    return { message: 'Email verified' };
  }

  async resendVerification(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (user && !user.emailVerified) {
      const emailVerificationToken = randomUUID();

      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerificationToken },
      });

      await this.mailService.sendVerificationEmail(
        user.email,
        emailVerificationToken,
      );
    }

    return {
      message:
        'If an account exists for this email, a verification link has been sent',
    };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (user) {
      const passwordResetToken = randomUUID();

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetToken,
          passwordResetExpires: new Date(Date.now() + RESET_TOKEN_TTL_MS),
        },
      });

      await this.mailService.sendPasswordResetEmail(
        user.email,
        passwordResetToken,
      );
    }

    return {
      message:
        'If an account exists for this email, a password reset link has been sent',
    };
  }

  async resetPassword(token: string, password: string) {
    const user = await this.prisma.user.findFirst({
      where: { passwordResetToken: token },
    });

    if (
      !user ||
      !user.passwordResetExpires ||
      user.passwordResetExpires.getTime() < Date.now()
    ) {
      throw new BadRequestException('Invalid or expired token');
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        passwordResetToken: null,
        passwordResetExpires: null,
      },
    });

    await this.sessionsService.revokeAllSessions(user.id);

    await this.audit.log(user.id, 'PASSWORD_RESET', 'User', user.id);

    await this.notifications.notify(
      user.id,
      'Password changed',
      'Your password was changed successfully. If this was not you, contact support immediately.',
    );

    return { message: 'Password reset successful' };
  }
}
