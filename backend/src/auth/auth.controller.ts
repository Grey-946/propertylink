import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Request as ExpressRequest } from 'express';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { GoogleAuthGuard } from './guards/google-auth.guard';

import { AuthService } from './auth.service';
import { GoogleProfilePayload } from './strategies/google.strategy';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

interface AuthenticatedUser {
  id: string;
  email: string;
  role: string;
  fullName: string;
  phone: string | null;
}

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
  ) {}

  private setRefreshCookie(
    res: Response,
    token: string,
  ) {
    res.cookie('pl_refresh', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  private checkOrigin(req: ExpressRequest) {
    const origin = req.headers.origin;

    if (
      origin !==
      (process.env.FRONTEND_URL ?? process.env.APP_URL)
    ) {
      throw new ForbiddenException(
        'Invalid request origin',
      );
    }
  }

  @Throttle({
    default: {
      limit: 5,
      ttl: 60000,
    },
  })
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);

    const result = await this.authService.login(
      dto,
      req.headers['user-agent'],
      req.ip,
    );

    this.setRefreshCookie(
      res,
      result.refreshToken,
    );

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('register')
  register(
    @Body() dto: RegisterDto,
  ) {
    return this.authService.register(dto);
  }

  @Get('google')
  @UseGuards(GoogleAuthGuard)
  googleLogin() {}

  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  async googleCallback(@Req() req: ExpressRequest, @Res() res: Response) {
    const profile = req.user as GoogleProfilePayload;
    const session = await this.authService.googleLogin(
      profile,
      req.headers['user-agent'] as string | undefined,
      req.ip,
    );

    // Set the refresh token in an HttpOnly cookie and redirect without any
    // tokens in the URL so they cannot leak via browser history, logs, or
    // Referer headers. The frontend exchanges the cookie via /auth/refresh.
    this.setRefreshCookie(res, session.refreshToken);

    const base = process.env.APP_URL ?? 'http://localhost:3000';
    return res.redirect(`${base}/auth/google-success`);
  }

  @Post('refresh')
  async refresh(
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);

    const result =
      await this.authService.refreshSession(
        req.cookies?.pl_refresh,
      );

    this.setRefreshCookie(
      res,
      result.refreshToken,
    );

    return {
      accessToken: result.accessToken,
    };
  }

  @Post('logout')
  async logout(
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);

    await this.authService.logoutSession(
      req.cookies?.pl_refresh,
    );

    res.clearCookie('pl_refresh', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/auth',
    });

    return {
      message: 'Logged out successfully',
    };
  }

  @Get('verify-email')
  verifyEmail(@Query('token') token: string) {
    return this.authService.verifyEmail(token);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('resend-verification')
  resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerification(dto.email);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.password);
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  getProfile(@Req() req: ExpressRequest) {
    const user = req.user as AuthenticatedUser;
    return this.authService.getProfile(user.id);
  }
}
