import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, type Profile } from 'passport-google-oauth20';

export interface GoogleProfilePayload {
  googleId: string;
  email: string;
  emailVerified?: boolean;
  firstName?: string;
  lastName?: string;
  fullName?: string;
}

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor() {
    super({
      clientID:
        process.env.GOOGLE_CLIENT_ID || 'google-oauth-not-configured',
      clientSecret:
        process.env.GOOGLE_CLIENT_SECRET || 'google-oauth-not-configured',
      callbackURL:
        process.env.GOOGLE_CALLBACK_URL ||
        'http://localhost:3001/auth/google/callback',
      scope: ['email', 'profile'],
    });
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
  ): Promise<GoogleProfilePayload> {
    const email = profile.emails?.[0]?.value;
    const emailVerified = profile.emails?.[0]?.verified ?? true;

    if (!email) {
      throw new UnauthorizedException('Google profile has no email');
    }

    return {
      googleId: profile.id,
      email: email.toLowerCase(),
      emailVerified,
      firstName: profile.name?.givenName,
      lastName: profile.name?.familyName,
      fullName: profile.displayName,
    };
  }
}
