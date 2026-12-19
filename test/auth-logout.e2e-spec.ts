import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { hashRefreshToken, PASSWORD_HASH_OPTIONS } from './../src/auth/auth.service.js';
import { configureApp } from './../src/config/app.config.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@auth-logout-e2e.example';
const TEST_EMAIL = `logout${TEST_EMAIL_DOMAIN}`;
const TEST_PASSWORD = 'SecurePassword123!';

function setCookiesFrom(response: request.Response): string[] {
  const header = response.headers['set-cookie'];
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? header : [header];
}

function cookieValueFrom(response: request.Response, name: string): string {
  const cookie = setCookiesFrom(response).find((value) =>
    value.startsWith(`${name}=`),
  );
  if (!cookie) {
    throw new Error(`${name} cookie not found`);
  }
  return decodeURIComponent(cookie.split(';')[0].slice(name.length + 1));
}

describe('POST /auth/logout (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let allowedOrigin: string;
  let seededUser: { id: string; name: string; email: string };

  const loginCookies = async (): Promise<{
    cookie: string;
    accessToken: string;
    refreshToken: string;
  }> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })
      .expect(200);
    const accessToken = cookieValueFrom(response, 'access_token');
    const refreshToken = cookieValueFrom(response, 'refresh_token');
    return {
      cookie: `access_token=${accessToken}; refresh_token=${refreshToken}`,
      accessToken,
      refreshToken,
    };
  };

  beforeAll(async () => {
    vi.stubEnv('OTP_REQUIRED', 'false');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const configService = app.get(ConfigService);
    configureApp(app, configService);
    await app.init();

    prisma = app.get(PrismaService);
    allowedOrigin = configService
      .getOrThrow<string>('FRONTEND_URL')
      .split(',')[0]
      .trim();

    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    seededUser = await prisma.user.create({
      data: {
        name: 'Logout Tester',
        email: TEST_EMAIL,
        password: await hash(TEST_PASSWORD, PASSWORD_HASH_OPTIONS),
      },
      select: {
        id: true,
        name: true,
        email: true,
        currency: true,
        countryCode: true,
        dateFormat: true,
        onboardingCompleted: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    vi.unstubAllEnvs();
    await app.close();
  });

  it('clears both auth cookies with matching attributes and returns a standard success response', async () => {
    const { cookie, accessToken, refreshToken } = await loginCookies();

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', cookie)
      .expect(200);

    expect(response.body).toEqual({
      success: true,
      message: 'Logged out successfully',
      data: {},
    });
    expect(response.text).not.toContain(accessToken);
    expect(response.text).not.toContain(refreshToken);

    const cookies = setCookiesFrom(response);
    expect(cookies).toHaveLength(2);

    const clearedAccess = cookies.find((value) =>
      value.startsWith('access_token='),
    );
    expect(clearedAccess).toBeDefined();
    expect(clearedAccess).toMatch(/^access_token=;/);
    expect(clearedAccess).toContain('Path=/');
    expect(clearedAccess).toContain('HttpOnly');
    expect(clearedAccess).toContain('SameSite=Lax');
    expect(clearedAccess).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(clearedAccess).not.toContain('Max-Age');
    expect(clearedAccess).not.toContain('Secure');
    expect(clearedAccess).not.toContain(accessToken);

    const clearedRefresh = cookies.find((value) =>
      value.startsWith('refresh_token='),
    );
    expect(clearedRefresh).toBeDefined();
    expect(clearedRefresh).toMatch(/^refresh_token=;/);
    expect(clearedRefresh).toContain('Path=/api/v1/auth');
    expect(clearedRefresh).toContain('HttpOnly');
    expect(clearedRefresh).toContain('SameSite=Lax');
    expect(clearedRefresh).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(clearedRefresh).not.toContain('Max-Age');
    expect(clearedRefresh).not.toContain('Secure');
    expect(clearedRefresh).not.toContain(refreshToken);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', 'access_token=')
      .expect(401);
  });

  it('revokes the refresh token so it can no longer renew the session', async () => {
    const { cookie, refreshToken } = await loginCookies();

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', cookie)
      .expect(200);

    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(refreshToken) },
      select: { revokedAt: true },
    });
    expect(stored?.revokedAt).toBeInstanceOf(Date);

    const refreshed = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `refresh_token=${refreshToken}`)
      .expect(401);
    expect(refreshed.body).toEqual({
      success: false,
      message: 'Invalid or expired refresh token',
    });
    expect(
      setCookiesFrom(refreshed).every((value) => /=;/.test(value)),
    ).toBe(true);
  });

  it('accepts a trusted Referer header as well as Origin', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Referer', `${allowedOrigin}/settings`)
      .expect(200);

    expect(response.body).toEqual({
      success: true,
      message: 'Logged out successfully',
      data: {},
    });
    expect(exposedCookieNames(response)).toEqual([
      'access_token',
      'refresh_token',
    ]);
  });

  it('is safe and consistent when already logged out or called repeatedly', async () => {
    const withoutCookie = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .expect(200);

    expect(withoutCookie.body).toEqual({
      success: true,
      message: 'Logged out successfully',
      data: {},
    });
    expect(exposedCookieNames(withoutCookie)).toEqual([
      'access_token',
      'refresh_token',
    ]);

    const clearedCookie = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', 'access_token=; refresh_token=')
      .expect(200);

    expect(clearedCookie.body).toEqual(withoutCookie.body);
    expect(exposedCookieNames(clearedCookie)).toEqual([
      'access_token',
      'refresh_token',
    ]);
  });

  it('rejects missing or untrusted origins without clearing the cookies', async () => {
    const { cookie } = await loginCookies();

    const missingOrigin = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .expect(403);
    expect(missingOrigin.body).toEqual({
      success: false,
      message: 'Request origin is not allowed',
    });
    expect(setCookiesFrom(missingOrigin)).toHaveLength(0);

    const disallowedOrigin = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .set('Origin', 'http://evil.example')
      .expect(403);
    expect(disallowedOrigin.body).toEqual({
      success: false,
      message: 'Request origin is not allowed',
    });
    expect(setCookiesFrom(disallowedOrigin)).toHaveLength(0);
  });

  it('does not revoke an already-issued stateless JWT before it expires', async () => {
    const { cookie } = await loginCookies();

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', cookie)
      .expect(200);

    // Access tokens stay stateless: logout revokes renewal, but a copied
    // token remains valid until its exp claim.
    const replayed = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(replayed.body.data.user).toEqual(seededUser);
  });

  function exposedCookieNames(response: request.Response): string[] {
    return setCookiesFrom(response).map((value) => value.split('=')[0]);
  }
});
