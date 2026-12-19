import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service.js';
import { extractAccessTokenFromRequest } from '../auth-cookie.js';
import { JWT_STRATEGY_NAME } from '../auth.constants.js';
import type { AuthenticatedUser, JwtPayload } from '../auth.types.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verifies the signed `access_token` cookie. Expired, tampered, wrongly signed
 * or missing tokens are rejected before `validate` runs. The user is then
 * loaded from the database so deleted accounts lose access immediately.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, JWT_STRATEGY_NAME) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: Request) => extractAccessTokenFromRequest(request),
      ]),
      ignoreExpiration: false,
      algorithms: ['HS256'],
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const userId = payload?.sub;
    if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
      throw new UnauthorizedException('Authentication required');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        currency: true,
        countryCode: true,
        dateFormat: true,
        onboardingCompleted: true,
        passwordChangedAt: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    // Access tokens issued before the latest password reset are rejected.
    // `iat` and passwordChangedAt are compared in whole seconds. Tokens minted
    // before `iat` existed in the payload have no claim to compare and remain
    // valid until they expire.
    if (
      typeof payload.iat === 'number' &&
      user.passwordChangedAt &&
      payload.iat < Math.floor(user.passwordChangedAt.getTime() / 1_000)
    ) {
      throw new UnauthorizedException('Authentication required');
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      currency: user.currency,
      countryCode: user.countryCode,
      dateFormat: user.dateFormat,
      onboardingCompleted: user.onboardingCompleted,
    };
  }
}
