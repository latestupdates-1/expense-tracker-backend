import type { ConfigService } from '@nestjs/config';
import {
  extractAccessTokenFromRequest,
  extractRefreshTokenFromRequest,
  getAccessTokenCookieOptions,
  getClearAccessTokenCookieOptions,
  getClearRefreshTokenCookieOptions,
  getRefreshTokenCookieOptions,
} from './auth-cookie.js';

describe('getAccessTokenCookieOptions', () => {
  const configWith = (values: Record<string, string | undefined>) =>
    ({
      get: (key: string) => values[key],
      getOrThrow: (key: string) => {
        const value = values[key];
        if (value === undefined) {
          throw new Error(`Missing ${key}`);
        }
        return value;
      },
    }) as unknown as ConfigService;

  it('sets development-safe cookie attributes', () => {
    const options = getAccessTokenCookieOptions(
      configWith({ NODE_ENV: 'development', JWT_EXPIRES_IN: '1h' }),
    );

    expect(options).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 3_600_000,
    });
  });

  it('enables Secure cookies in production', () => {
    const options = getAccessTokenCookieOptions(
      configWith({ NODE_ENV: 'production', JWT_EXPIRES_IN: '15m' }),
    );

    expect(options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 900_000,
    });
  });

  it('derives maxAge from JWT_EXPIRES_IN', () => {
    const options = getAccessTokenCookieOptions(
      configWith({ JWT_EXPIRES_IN: '7d' }),
    );

    expect(options.maxAge).toBe(604_800_000);
    expect(options.secure).toBe(false);
  });
});

describe('getClearAccessTokenCookieOptions', () => {
  const configWith = (values: Record<string, string | undefined>) =>
    ({
      get: (key: string) => values[key],
    }) as unknown as ConfigService;

  it('matches the path and attributes used when setting the cookie', () => {
    expect(
      getClearAccessTokenCookieOptions(configWith({ NODE_ENV: 'development' })),
    ).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
  });

  it('enables Secure in production and never carries a maxAge', () => {
    const options = getClearAccessTokenCookieOptions(
      configWith({ NODE_ENV: 'production' }),
    );

    expect(options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
    expect(options).not.toHaveProperty('maxAge');
  });
});

describe('refresh token cookie options', () => {
  const configWith = (values: Record<string, string | undefined>) =>
    ({
      get: (key: string) => values[key],
      getOrThrow: (key: string) => {
        const value = values[key];
        if (value === undefined) {
          throw new Error(`Missing ${key}`);
        }
        return value;
      },
    }) as unknown as ConfigService;

  it('scopes the refresh cookie to the auth endpoints and uses JWT_REFRESH_EXPIRES_IN', () => {
    const options = getRefreshTokenCookieOptions(
      configWith({
        NODE_ENV: 'development',
        JWT_REFRESH_EXPIRES_IN: '30d',
      }),
    );

    expect(options).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: 30 * 24 * 60 * 60 * 1_000,
    });
  });

  it('defaults the refresh lifetime to 7d when JWT_REFRESH_EXPIRES_IN is unset', () => {
    const options = getRefreshTokenCookieOptions(
      configWith({ NODE_ENV: 'production' }),
    );

    expect(options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1_000,
    });
  });

  it('clears the refresh cookie with matching attributes and no maxAge', () => {
    expect(
      getClearRefreshTokenCookieOptions(configWith({ NODE_ENV: 'production' })),
    ).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
  });
});

describe('extractRefreshTokenFromRequest', () => {
  const requestWithCookie = (cookie?: string) => ({
    headers: cookie === undefined ? {} : { cookie },
  });

  it('extracts only the refresh token from a Cookie header', () => {
    expect(
      extractRefreshTokenFromRequest(
        requestWithCookie('access_token=a.b.c; refresh_token=raw-refresh; theme=dark'),
      ),
    ).toBe('raw-refresh');
  });

  it('returns null when the refresh cookie is absent or empty', () => {
    expect(
      extractRefreshTokenFromRequest(requestWithCookie('access_token=a.b.c')),
    ).toBeNull();
    expect(
      extractRefreshTokenFromRequest(requestWithCookie('refresh_token=')),
    ).toBeNull();
  });
});

describe('extractAccessTokenFromRequest', () => {
  const requestWithCookie = (cookie?: string) => ({
    headers: cookie === undefined ? {} : { cookie },
  });

  it('extracts the access token from a Cookie header', () => {
    expect(
      extractAccessTokenFromRequest(
        requestWithCookie('theme=dark; access_token=abc.def.ghi; other=1'),
      ),
    ).toBe('abc.def.ghi');
  });

  it('decodes cookie values', () => {
    expect(
      extractAccessTokenFromRequest(
        requestWithCookie('access_token=abc%2Edef'),
      ),
    ).toBe('abc.def');
  });

  it('returns null when the cookie is absent or empty', () => {
    expect(extractAccessTokenFromRequest(requestWithCookie())).toBeNull();
    expect(
      extractAccessTokenFromRequest(requestWithCookie('theme=dark')),
    ).toBeNull();
    expect(
      extractAccessTokenFromRequest(requestWithCookie('access_token=')),
    ).toBeNull();
    expect(
      extractAccessTokenFromRequest(requestWithCookie('access_token')),
    ).toBeNull();
  });

  it('returns null for malformed encoding', () => {
    expect(
      extractAccessTokenFromRequest(requestWithCookie('access_token=%E0%A4%A')),
    ).toBeNull();
  });
});
