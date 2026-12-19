export const AUTH_COOKIE_NAME = 'access_token';
export const REFRESH_COOKIE_NAME = 'refresh_token';
/** Refresh cookie is only sent to auth endpoints (global prefix /api, v1). */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
/** Refresh token lifetime when JWT_REFRESH_EXPIRES_IN is not configured. */
export const DEFAULT_REFRESH_EXPIRES_IN = '7d';
export const JWT_STRATEGY_NAME = 'jwt';
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
export const INVALID_REFRESH_TOKEN_MESSAGE = 'Invalid or expired refresh token';
