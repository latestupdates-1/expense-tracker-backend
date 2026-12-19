import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { getCorsOrigins } from '../../config/app.config.js';
import { JWT_STRATEGY_NAME } from '../auth.constants.js';
import type { AuthenticatedUser } from '../auth.types.js';
import { isTrustedRequestOrigin } from '../request-origin.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Protects routes with the JWT cookie strategy. For state-changing requests it
 * additionally requires an Origin/Referer matching FRONTEND_URL, providing
 * CSRF defense in depth alongside the cookie's SameSite=Lax setting.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard(JWT_STRATEGY_NAME) {
  private readonly allowedOrigins: string[];

  constructor(configService: ConfigService) {
    super();
    this.allowedOrigins = getCorsOrigins(configService);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);

    const request = context.switchToHttp().getRequest<Request>();
    if (!SAFE_METHODS.has(request.method.toUpperCase())) {
      this.assertTrustedOrigin(request);
    }

    return true;
  }

  handleRequest<TUser = AuthenticatedUser>(err: unknown, user: TUser): TUser {
    if (err || !user) {
      throw new UnauthorizedException('Authentication required');
    }
    return user;
  }

  private assertTrustedOrigin(request: Request): void {
    if (!isTrustedRequestOrigin(request, this.allowedOrigins)) {
      throw new ForbiddenException('Request origin is not allowed');
    }
  }
}
