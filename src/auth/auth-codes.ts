import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import type { AuthCodePurpose } from '../generated/prisma/client.js';

/** Random bytes used for login challenge and trusted-device cookie tokens. */
export const AUTH_OPAQUE_TOKEN_BYTES = 32;
export const AUTH_CODE_LENGTH = 6;
export const MAX_USER_AGENT_LENGTH = 255;
export const MAX_DEVICE_LABEL_LENGTH = 255;

const SIX_DIGIT_CODE_PATTERN = /^\d{6}$/;

/** Generates a zero-padded 6-digit code with a CSPRNG. */
export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(AUTH_CODE_LENGTH, '0');
}

/** Generates a 32-byte URL-safe base64 token used only in HttpOnly cookies. */
export function generateOpaqueToken(): string {
  return randomBytes(AUTH_OPAQUE_TOKEN_BYTES).toString('base64url');
}

/** Stores only the SHA-256 hash of challenge and trusted-device tokens. */
export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * HMAC-SHA256 of a code, keyed with AUTH_CODE_HMAC_SECRET. Purpose and user id
 * are bound into the input so a code cannot be replayed across users or flows.
 */
export function hashAuthCode(
  secret: string,
  purpose: AuthCodePurpose,
  userId: string,
  code: string,
): string {
  return createHmac('sha256', secret)
    .update(`${purpose}:${userId}:${code}`)
    .digest('hex');
}

/** Constant-time comparison of two hex-encoded hashes. */
export function safeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}

/** Removes spaces and hyphens users commonly type inside a 6-digit code. */
export function stripCodeSeparators(value: string): string {
  return value.replace(/[\s-]/g, '');
}

export function isSixDigitCode(value: string): boolean {
  return SIX_DIGIT_CODE_PATTERN.test(value);
}

/** Truncates optional request metadata for storage in VARCHAR(255). */
export function truncateNullable(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const cleaned = value.replace(/\0/g, '').trim();
  if (!cleaned) {
    return null;
  }
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

function detectBrowser(userAgent: string): string | null {
  if (/\bEdg[A-Z]?\//.test(userAgent)) return 'Edge';
  if (/\bOPR\//.test(userAgent) || /\bOpera\b/.test(userAgent)) return 'Opera';
  if (/\bFirefox\//.test(userAgent) || /\bFxiOS\//.test(userAgent)) {
    return 'Firefox';
  }
  if (
    /\bChrome\//.test(userAgent) ||
    /\bCriOS\//.test(userAgent) ||
    /\bChromium\//.test(userAgent)
  ) {
    return 'Chrome';
  }
  if (/\bSafari\//.test(userAgent) && /\bVersion\//.test(userAgent)) {
    return 'Safari';
  }
  return null;
}

function detectOs(userAgent: string): string | null {
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return 'iOS';
  if (/\bAndroid\b/.test(userAgent)) return 'Android';
  if (/\bCrOS\b/.test(userAgent)) return 'ChromeOS';
  if (/\bWindows NT\b/.test(userAgent)) return 'Windows';
  if (/\bMac OS X\b/.test(userAgent) || /\bMacintosh\b/.test(userAgent)) {
    return 'macOS';
  }
  if (/\bLinux\b/.test(userAgent)) return 'Linux';
  return null;
}

/**
 * Human-readable device label derived from the user agent (for example
 * "Chrome on Windows"). Purely informational: never used for auth decisions.
 */
export function deriveTrustedDeviceLabel(
  userAgent: string | null | undefined,
): string | null {
  if (typeof userAgent !== 'string') {
    return null;
  }
  // Replace ASCII control characters with spaces before collapsing whitespace.
  let sanitized = '';
  for (const character of userAgent) {
    const code = character.charCodeAt(0);
    sanitized += code <= 0x1f || code === 0x7f ? ' ' : character;
  }
  const cleaned = sanitized.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return null;
  }

  const browser = detectBrowser(cleaned);
  const os = detectOs(cleaned);
  const label =
    browser && os
      ? `${browser} on ${os}`
      : (browser ?? os ?? cleaned);

  return truncateNullable(label, MAX_DEVICE_LABEL_LENGTH);
}
