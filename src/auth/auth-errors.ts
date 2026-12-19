import { HttpException } from '@nestjs/common';

export interface AuthHttpErrorOptions {
  status: number;
  code: string;
  message: string;
  /** Extra fields merged into the `data` object of the error body. */
  extra?: Record<string, unknown>;
  /** Adds `data.retryAfterSeconds` and the `Retry-After` response header. */
  retryAfterSeconds?: number;
  /** Tells the controller to clear the `login_challenge` cookie. */
  clearChallengeCookie?: boolean;
}

/**
 * Structured auth failure. The response body is:
 * `{ success: false, message, code, data: { code, ...extra } }`.
 * Both `code` (existing project convention) and `data.code` are present so
 * existing clients and clients following the auth spec can read it.
 */
export class AuthHttpException extends HttpException {
  readonly code: string;
  readonly data: Record<string, unknown>;
  readonly retryAfterSeconds?: number;
  readonly clearChallengeCookie: boolean;

  constructor(options: AuthHttpErrorOptions) {
    const retryAfterSeconds =
      options.retryAfterSeconds !== undefined
        ? Math.max(1, Math.ceil(options.retryAfterSeconds))
        : undefined;
    const data: Record<string, unknown> = {
      ...options.extra,
      code: options.code,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    };

    super(
      {
        message: options.message,
        code: options.code,
        data,
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      },
      options.status,
    );
    this.name = 'AuthHttpException';
    this.code = options.code;
    this.data = data;
    this.retryAfterSeconds = retryAfterSeconds;
    this.clearChallengeCookie = options.clearChallengeCookie ?? false;
  }
}

export function authError(options: AuthHttpErrorOptions): AuthHttpException {
  return new AuthHttpException(options);
}
