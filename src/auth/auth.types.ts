import type { DateFormat } from '../generated/prisma/client.js';

/** Claims carried in the signed access token. Only the user identifier is included. */
export interface JwtPayload {
  sub: string;
  iat?: number;
  exp?: number;
}

/**
 * Sanitized authenticated principal attached to requests by JwtStrategy and
 * exposed through `@CurrentUser()`. Never contains credentials or internal data.
 */
export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  currency: string | null;
  countryCode: string | null;
  dateFormat: DateFormat;
  onboardingCompleted: boolean;
}
