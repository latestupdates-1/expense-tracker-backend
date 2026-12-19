export const AUTH_COOKIE_NAME = 'access_token';
export const REFRESH_COOKIE_NAME = 'refresh_token';
export const LOGIN_CHALLENGE_COOKIE_NAME = 'login_challenge';
export const TRUSTED_DEVICE_COOKIE_NAME = 'trusted_device';
/** Refresh, challenge and trusted-device cookies are scoped to the auth endpoints (global prefix /api, v1). */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
/** Refresh token lifetime when JWT_REFRESH_EXPIRES_IN is not configured. */
export const DEFAULT_REFRESH_EXPIRES_IN = '7d';
export const JWT_STRATEGY_NAME = 'jwt';
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
export const INVALID_REFRESH_TOKEN_MESSAGE = 'Invalid or expired refresh token';

export const OTP_REQUIRED_MESSAGE = 'Verification code sent';
export const EMAIL_SEND_FAILED_CODE = 'EMAIL_SEND_FAILED';
export const EMAIL_SEND_FAILED_MESSAGE =
  "We couldn't send your verification code. Please try again in a moment.";
export const CHALLENGE_EXPIRED_CODE = 'CHALLENGE_EXPIRED';
export const CHALLENGE_EXPIRED_MESSAGE =
  'Your verification session expired. Please sign in again.';
export const OTP_INVALID_CODE = 'OTP_INVALID';
export const OTP_INVALID_MESSAGE = 'That code is incorrect.';
export const OTP_TOO_MANY_ATTEMPTS_CODE = 'OTP_TOO_MANY_ATTEMPTS';
export const OTP_TOO_MANY_ATTEMPTS_MESSAGE =
  'Too many incorrect attempts. Please sign in again.';
export const OTP_RESEND_COOLDOWN_CODE = 'OTP_RESEND_COOLDOWN';
export const OTP_RESEND_LIMIT_CODE = 'OTP_RESEND_LIMIT';
export const OTP_RESEND_LIMIT_MESSAGE =
  "You've reached the resend limit. Please sign in again.";
export const OTP_RESEND_COOLDOWN_MESSAGE =
  'Please wait before requesting another code.';
export const FORGOT_PASSWORD_MESSAGE =
  "If an account exists for this email, we've sent a 6-digit code.";
export const RESET_CODE_INVALID_CODE = 'RESET_CODE_INVALID';
export const RESET_CODE_INVALID_MESSAGE = 'That code is invalid or has expired.';
export const PASSWORD_UPDATED_MESSAGE =
  'Password updated. You can now sign in.';
export const RATE_LIMITED_CODE = 'RATE_LIMITED';
export const RATE_LIMITED_MESSAGE =
  'Too many attempts. Please try again later.';
