import type { Request } from 'express';

const MAX_IP_LENGTH = 45;

/**
 * Returns the client IP Express derived using the configured `trust proxy`
 * setting. X-Forwarded-For is never read directly here: unless Express is
 * configured to trust the proxy hop, a client-supplied header is ignored.
 */
export function getClientIp(
  request: Pick<Request, 'ip' | 'socket'>,
): string {
  const raw =
    (typeof request.ip === 'string' && request.ip.trim()) ||
    request.socket?.remoteAddress ||
    'unknown';
  const normalized = raw.trim().replace(/^::ffff:/i, '');
  return normalized.slice(0, MAX_IP_LENGTH) || 'unknown';
}
