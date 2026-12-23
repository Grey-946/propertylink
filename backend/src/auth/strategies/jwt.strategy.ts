import {
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

import { ConfigService } from "@nestjs/config";

import { PassportStrategy } from "@nestjs/passport";

import {
  ExtractJwt,
  Strategy,
} from "passport-jwt";

import { PrismaService } from "../../prisma/prisma.service";

@Injectable()
export class JwtStrategy extends PassportStrategy(
  Strategy,
) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest:
        ExtractJwt.fromAuthHeaderAsBearerToken(),

      ignoreExpiration: false,

      secretOrKey:
        config.getOrThrow<string>("JWT_SECRET"),

      issuer: "propertylink-api",
      audience: "propertylink-web",
      algorithms: ["HS256"],
    });
  }

  async validate(payload: {
    sub: string;
    sid: string;
    type: string;
  }) {
    if (
      payload.type !== 'access' ||
      !payload.sid
    ) {
      throw new UnauthorizedException(
        'Invalid access token',
      );
    }

    const session =
      await this.prisma.userSession.findFirst({
        where: {
          id: payload.sid,
          userId: payload.sub,
          revokedAt: null,
          expiresAt: {
            gt: new Date(),
          },
        },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              role: true,
              emailVerified: true,
              accountStatus: true,
              permissions: true,
            },
          },
        },
      });

    if (
      !session ||
      !session.user.emailVerified ||
      session.user.accountStatus !== 'ACTIVE'
    ) {
      throw new UnauthorizedException(
        'Account or session unavailable',
      );
    }

    return {
      sub: session.user.id,
      id: session.user.id,
      sid: session.id,
      fullName: session.user.fullName,
      email: session.user.email,
      role: session.user.role,
      permissions: session.user.permissions ?? [],
    };
  }
}