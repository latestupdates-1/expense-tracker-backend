import type { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request } from 'express';
import { parseDurationToMs } from '../config/duration.js';
import {
  getOtpTtlMinutes,
  getTrustedDeviceDays,
} from './auth.config.js';
import {
  AUTH_COOKIE_NAME,
  DEFAULT_REFRESH_EXPIRES_IN,
  LOGIN_CHALLENGE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  TRUSTED_DEVICE_COOKIE_NAME,
} from './auth.constants.js';

/**
 * Attributes shared by the set and clear operations so the browser matches and
 * removes the same cookie.
 * - HttpOnly prevents JavaScript access (no localStorage/sessionStorage).
 * - Secure is enabled in production.
 * - SameSite=Lax blocks cross-site cookie sending on state-changing requests,
 *   while working for same-site frontends (including different localhost ports).
 */
function getBaseCookieOptions(
  configService: ConfigService,
  path: string,
): CookieOptions {
  const isProduction = configService.get<string>('NODE_ENV') === 'production';

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path,
  };
}

/** Refresh token lifetime: JWT_REFRESH_EXPIRES_IN, or 7d when unset. */
export function getRefreshExpiresIn(configService: ConfigService): string {
  return (
    configService.get<string>('JWT_REFRESH_EXPIRES_IN') ??
    DEFAULT_REFRESH_EXPIRES_IN
  );
}

/** Cookie settings for issuing the access token; maxAge matches the JWT lifetime. */
export function getAccessTokenCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return {
    ...getBaseCookieOptions(configService, '/'),
    maxAge: parseDurationToMs(
      configService.getOrThrow<string>('JWT_EXPIRES_IN'),
    ),
  };
}

/** Cookie settings for clearing the access token with matching attributes. */
export function getClearAccessTokenCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return getBaseCookieOptions(configService, '/');
}

/** Cookie settings for issuing the refresh token; scoped to the auth endpoints. */
export function getRefreshTokenCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return {
    ...getBaseCookieOptions(configService, REFRESH_COOKIE_PATH),
    maxAge: parseDurationToMs(getRefreshExpiresIn(configService)),
  };
}

/** Cookie settings for clearing the refresh token with matching attributes. */
export function getClearRefreshTokenCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return getBaseCookieOptions(configService, REFRESH_COOKIE_PATH);
}

/** Login challenge cookie: scoped to auth endpoints, lives as long as the OTP TTL. */
export function getLoginChallengeCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return {
    ...getBaseCookieOptions(configService, REFRESH_COOKIE_PATH),
    maxAge: getOtpTtlMinutes(configService) * 60_000,
  };
}

/** Cookie settings for clearing the login challenge with matching attributes. */
export function getClearLoginChallengeCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return getBaseCookieOptions(configService, REFRESH_COOKIE_PATH);
}

/** Trusted-device cookie: scoped to auth endpoints, lives TRUSTED_DEVICE_DAYS days. */
export function getTrustedDeviceCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return {
    ...getBaseCookieOptions(configService, REFRESH_COOKIE_PATH),
    maxAge: getTrustedDeviceDays(configService) * 24 * 60 * 60 * 1_000,
  };
}

/** Cookie settings for clearing a trusted-device cookie with matching attributes. */
export function getClearTrustedDeviceCookieOptions(
  configService: ConfigService,
): CookieOptions {
  return getBaseCookieOptions(configService, REFRESH_COOKIE_PATH);
}

/** Reads a named cookie from the raw Cookie header without extra middleware. */
function extractCookieFromRequest(
  request: Pick<Request, 'headers'>,
  name: string,
): string | null {
  const header = request.headers?.cookie;
  if (!header) {
    return null;
  }

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) {
      continue;
    }
    if (part.slice(0, separator).trim() !== name) {
      continue;
    }
    const rawValue = part.slice(separator + 1).trim();
    if (!rawValue) {
      return null;
    }
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return null;
    }
  }

  return null;
}

/** Reads the access token from the raw Cookie header. */
export function extractAccessTokenFromRequest(
  request: Pick<Request, 'headers'>,
): string | null {
  return extractCookieFromRequest(request, AUTH_COOKIE_NAME);
}

/** Reads the refresh token from the raw Cookie header. */
export function extractRefreshTokenFromRequest(
  request: Pick<Request, 'headers'>,
): string | null {
  return extractCookieFromRequest(request, REFRESH_COOKIE_NAME);
}

/** Reads the login challenge token from the raw Cookie header. */
export function extractLoginChallengeFromRequest(
  request: Pick<Request, 'headers'>,
): string | null {
  return extractCookieFromRequest(request, LOGIN_CHALLENGE_COOKIE_NAME);
}

/** Reads the trusted-device token from the raw Cookie header. */
export function extractTrustedDeviceFromRequest(
  request: Pick<Request, 'headers'>,
): string | null {
  return extractCookieFromRequest(request, TRUSTED_DEVICE_COOKIE_NAME);
}
