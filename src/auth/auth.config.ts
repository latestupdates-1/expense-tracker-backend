import type { ConfigService } from '@nestjs/config';

/**
 * Non-production fallback for AUTH_CODE_HMAC_SECRET so local development and
 * tests work without configuring every secret. Production validation requires
 * a configured secret of at least 32 characters (see validateAuthEnvironment).
 */
export const AUTH_CODE_HMAC_DEV_FALLBACK =
  'development-only-auth-code-hmac-secret-do-not-use-in-production';

export const OTP_TTL_MINUTES_DEFAULT = 10;
export const RESET_CODE_TTL_MINUTES_DEFAULT = 10;
export const OTP_MAX_ATTEMPTS_DEFAULT = 5;
export const OTP_RESEND_COOLDOWN_SECONDS_DEFAULT = 60;
export const OTP_MAX_RESENDS_DEFAULT = 3;
export const TRUSTED_DEVICE_DAYS_DEFAULT = 30;

export const AUTH_CODE_HMAC_SECRET_MIN_LENGTH = 32;

export const AUTH_RATE_LIMIT_ENV_DEFAULTS = {
  loginFailureLimit: 10,
  loginFailureWindowMinutes: 15,
  loginIpLimit: 100,
  loginIpWindowMinutes: 15,
  verifyOtpIpLimit: 20,
  verifyOtpIpWindowMinutes: 15,
  forgotPasswordEmailLimit: 3,
  forgotPasswordEmailWindowMinutes: 60,
  forgotPasswordIpLimit: 10,
  forgotPasswordIpWindowMinutes: 60,
  resetPasswordIpLimit: 10,
  resetPasswordIpWindowMinutes: 15,
} as const;

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

export interface AuthRateLimitPolicies {
  loginFailure: RateLimitPolicy;
  loginIp: RateLimitPolicy;
  verifyOtpIp: RateLimitPolicy;
  forgotPasswordEmail: RateLimitPolicy;
  forgotPasswordIp: RateLimitPolicy;
  resetPasswordIp: RateLimitPolicy;
}

function parsePositiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (!/^[1-9]\d*$/.test(value.trim())) {
    return fallback;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function getPositiveInteger(
  configService: ConfigService,
  key: string,
  fallback: number,
): number {
  return parsePositiveInteger(configService.get<string>(key), fallback);
}

export function getOtpRequired(configService: ConfigService): boolean {
  const raw = configService.get<string>('OTP_REQUIRED');
  if (raw === undefined) {
    return true;
  }
  return raw.trim().toLowerCase() !== 'false';
}

export function getOtpTtlMinutes(configService: ConfigService): number {
  return getPositiveInteger(
    configService,
    'OTP_TTL_MINUTES',
    OTP_TTL_MINUTES_DEFAULT,
  );
}

export function getResetCodeTtlMinutes(configService: ConfigService): number {
  return getPositiveInteger(
    configService,
    'RESET_CODE_TTL_MINUTES',
    RESET_CODE_TTL_MINUTES_DEFAULT,
  );
}

export function getOtpMaxAttempts(configService: ConfigService): number {
  return getPositiveInteger(
    configService,
    'OTP_MAX_ATTEMPTS',
    OTP_MAX_ATTEMPTS_DEFAULT,
  );
}

export function getOtpResendCooldownSeconds(
  configService: ConfigService,
): number {
  return getPositiveInteger(
    configService,
    'OTP_RESEND_COOLDOWN_SECONDS',
    OTP_RESEND_COOLDOWN_SECONDS_DEFAULT,
  );
}

export function getOtpMaxResends(configService: ConfigService): number {
  return getPositiveInteger(
    configService,
    'OTP_MAX_RESENDS',
    OTP_MAX_RESENDS_DEFAULT,
  );
}

export function getTrustedDeviceDays(configService: ConfigService): number {
  return getPositiveInteger(
    configService,
    'TRUSTED_DEVICE_DAYS',
    TRUSTED_DEVICE_DAYS_DEFAULT,
  );
}

export function getAuthCodeHmacSecret(configService: ConfigService): string {
  const configured = configService.get<string>('AUTH_CODE_HMAC_SECRET');
  return configured && configured.trim().length > 0
    ? configured
    : AUTH_CODE_HMAC_DEV_FALLBACK;
}

function minutesToMs(minutes: number): number {
  return minutes * 60_000;
}

export function getAuthRateLimitPolicies(
  configService: ConfigService,
): AuthRateLimitPolicies {
  const d = AUTH_RATE_LIMIT_ENV_DEFAULTS;
  return {
    loginFailure: {
      limit: getPositiveInteger(
        configService,
        'AUTH_LOGIN_FAILURE_LIMIT',
        d.loginFailureLimit,
      ),
      windowMs: minutesToMs(
        getPositiveInteger(
          configService,
          'AUTH_LOGIN_FAILURE_WINDOW_MINUTES',
          d.loginFailureWindowMinutes,
        ),
      ),
    },
    loginIp: {
      limit: getPositiveInteger(
        configService,
        'AUTH_LOGIN_IP_LIMIT',
        d.loginIpLimit,
      ),
      windowMs: minutesToMs(
        getPositiveInteger(
          configService,
          'AUTH_LOGIN_IP_WINDOW_MINUTES',
          d.loginIpWindowMinutes,
        ),
      ),
    },
    verifyOtpIp: {
      limit: getPositiveInteger(
        configService,
        'AUTH_VERIFY_OTP_IP_LIMIT',
        d.verifyOtpIpLimit,
      ),
      windowMs: minutesToMs(
        getPositiveInteger(
          configService,
          'AUTH_VERIFY_OTP_IP_WINDOW_MINUTES',
          d.verifyOtpIpWindowMinutes,
        ),
      ),
    },
    forgotPasswordEmail: {
      limit: getPositiveInteger(
        configService,
        'AUTH_FORGOT_PASSWORD_EMAIL_LIMIT',
        d.forgotPasswordEmailLimit,
      ),
      windowMs: minutesToMs(
        getPositiveInteger(
          configService,
          'AUTH_FORGOT_PASSWORD_EMAIL_WINDOW_MINUTES',
          d.forgotPasswordEmailWindowMinutes,
        ),
      ),
    },
    forgotPasswordIp: {
      limit: getPositiveInteger(
        configService,
        'AUTH_FORGOT_PASSWORD_IP_LIMIT',
        d.forgotPasswordIpLimit,
      ),
      windowMs: minutesToMs(
        getPositiveInteger(
          configService,
          'AUTH_FORGOT_PASSWORD_IP_WINDOW_MINUTES',
          d.forgotPasswordIpWindowMinutes,
        ),
      ),
    },
    resetPasswordIp: {
      limit: getPositiveInteger(
        configService,
        'AUTH_RESET_PASSWORD_IP_LIMIT',
        d.resetPasswordIpLimit,
      ),
      windowMs: minutesToMs(
        getPositiveInteger(
          configService,
          'AUTH_RESET_PASSWORD_IP_WINDOW_MINUTES',
          d.resetPasswordIpWindowMinutes,
        ),
      ),
    },
  };
}

/**
 * Number of reverse-proxy hops Express should trust when deriving `req.ip`
 * from X-Forwarded-For. Fly.io runs one proxy in front of the app, so
 * production defaults to 1. Outside production no proxy is trusted, which
 * prevents clients from spoofing X-Forwarded-For on direct connections.
 */
export function getTrustProxyHops(configService: ConfigService): number {
  const raw = configService.get<string>('TRUST_PROXY_HOPS');
  if (raw !== undefined && /^\d+$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isSafeInteger(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return configService.get<string>('NODE_ENV') === 'production' ? 1 : 0;
}

function readNonEmptyString(
  source: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = source[key];
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

/**
 * Production-only auth configuration checks that class-validator cannot
 * express. Error messages name variables but never echo configured values.
 */
export function validateAuthEnvironment(config: Record<string, unknown>): void {
  const nodeEnv = readNonEmptyString(config, 'NODE_ENV') ?? 'development';
  if (nodeEnv !== 'production') {
    return;
  }

  if (!readNonEmptyString(config, 'AUTH_CODE_HMAC_SECRET')) {
    throw new Error(
      'Invalid environment configuration: AUTH_CODE_HMAC_SECRET is required in production (at least 32 characters)',
    );
  }
}
