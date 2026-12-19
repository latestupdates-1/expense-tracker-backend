import type { Request } from 'express';

/**
 * Returns true when an unsafe request carries an Origin (or Referer) matching
 * one of the configured frontend origins. Used as CSRF defense in depth for
 * cookie-authenticated requests and for the cookie-clearing logout endpoint.
 */
export function isTrustedRequestOrigin(
  request: Pick<Request, 'headers'>,
  allowedOrigins: string[],
): boolean {
  const originHeader = request.headers.origin;
  const refererHeader = request.headers.referer;
  let requestOrigin: string | undefined;

  if (typeof originHeader === 'string') {
    requestOrigin = originHeader;
  } else if (typeof refererHeader === 'string') {
    try {
      requestOrigin = new URL(refererHeader).origin;
    } catch {
      return false;
    }
  }

  return requestOrigin !== undefined && allowedOrigins.includes(requestOrigin);
}
