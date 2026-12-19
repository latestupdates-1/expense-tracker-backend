import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import {
  hashRefreshToken,
  PASSWORD_HASH_OPTIONS,
} from './../src/auth/auth.service.js';
import type { JwtPayload } from './../src/auth/auth.types.js';
import { configureApp } from './../src/config/app.config.js';
import { parseDurationToSeconds } from './../src/config/duration.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@auth-refresh-e2e.example';
const TEST_EMAIL = `refresh${TEST_EMAIL_DOMAIN}`;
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

describe('POST /auth/refresh and rotation (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let allowedOrigin: string;
  let expectedAccessSeconds: number;
  let expectedRefreshSeconds: number;
  let seededUser: {
    id: string;
    name: string;
    email: string;
    currency: string | null;
    countryCode: string | null;
    dateFormat: string;
    onboardingCompleted: boolean;
  };

  const login = async (): Promise<{
    accessToken: string;
    refreshToken: string;
  }> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', allowedOrigin)
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })
      .expect(200);
    return {
      accessToken: cookieValueFrom(response, 'access_token'),
      refreshToken: cookieValueFrom(response, 'refresh_token'),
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
    jwtService = app.get(JwtService);
    allowedOrigin = configService
      .getOrThrow<string>('FRONTEND_URL')
      .split(',')[0]
      .trim();
    expectedAccessSeconds = parseDurationToSeconds(
      configService.getOrThrow<string>('JWT_EXPIRES_IN'),
    );
    expectedRefreshSeconds = parseDurationToSeconds(
      configService.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d',
    );

    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    seededUser = await prisma.user.create({
      data: {
        name: 'Refresh Tester',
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

  it('issues a new access token and rotates the refresh token', async () => {
    const { refreshToken } = await login();

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `access_token=expired.or.invalid; refresh_token=${refreshToken}`)
      .expect(200);

    expect(response.body).toEqual({
      success: true,
      message: 'Session refreshed successfully',
      data: { user: seededUser },
    });
    expect(Object.keys(response.body.data.user).sort()).toEqual([
      'countryCode',
      'currency',
      'dateFormat',
      'email',
      'id',
      'name',
      'onboardingCompleted',
    ]);
    expect(response.text).not.toMatch(/password|\$argon2id\$/i);

    const cookies = setCookiesFrom(response);
    expect(cookies).toHaveLength(2);

    const newAccessToken = cookieValueFrom(response, 'access_token');
    const newRefreshToken = cookieValueFrom(response, 'refresh_token');
    expect(newAccessToken.split('.')).toHaveLength(3);
    expect(newRefreshToken).not.toBe(refreshToken);
    expect(response.text).not.toContain(newAccessToken);
    expect(response.text).not.toContain(newRefreshToken);

    const accessCookie = cookies.find((value) =>
      value.startsWith('access_token='),
    );
    expect(accessCookie).toContain('Max-Age=' + expectedAccessSeconds);
    expect(accessCookie).toContain('Path=/');
    expect(accessCookie).toContain('HttpOnly');

    const refreshCookie = cookies.find((value) =>
      value.startsWith('refresh_token='),
    );
    expect(refreshCookie).toContain('Max-Age=' + expectedRefreshSeconds);
    expect(refreshCookie).toContain('Path=/api/v1/auth');
    expect(refreshCookie).toContain('HttpOnly');

    // The new access token authenticates protected routes.
    const payload = await jwtService.verifyAsync<JwtPayload>(newAccessToken);
    expect(payload.sub).toBe(seededUser.id);
    const me = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `access_token=${newAccessToken}`)
      .expect(200);
    expect(me.body.data.user).toEqual(seededUser);

    // Old token row is revoked, new token is stored as a hash in the same family.
    const oldRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(refreshToken) },
      select: { revokedAt: true, familyId: true },
    });
    expect(oldRow.revokedAt).toBeInstanceOf(Date);
    const newRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(newRefreshToken) },
      select: { revokedAt: true, familyId: true, userId: true },
    });
    expect(newRow.revokedAt).toBeNull();
    expect(newRow.familyId).toBe(oldRow.familyId);
    expect(newRow.userId).toBe(seededUser.id);
  });

  it('lets an expired access token be renewed while the refresh token is valid', async () => {
    const { refreshToken } = await login();
    const expiredAccess = new JwtService({
      secret: app.get(ConfigService).getOrThrow<string>('JWT_SECRET'),
    }).sign({
      sub: seededUser.id,
      exp: Math.floor(Date.now() / 1_000) - 60,
    });

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `access_token=${expiredAccess}`)
      .expect(401);

    const refreshed = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `access_token=${expiredAccess}; refresh_token=${refreshToken}`)
      .expect(200);

    const newAccessToken = cookieValueFrom(refreshed, 'access_token');
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `access_token=${newAccessToken}`)
      .expect(200);
  });

  it('rejects a replayed rotated token and revokes the whole family', async () => {
    const { refreshToken: firstToken } = await login();

    const firstRefresh = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `refresh_token=${firstToken}`)
      .expect(200);
    const rotatedToken = cookieValueFrom(firstRefresh, 'refresh_token');

    // Replaying the old token fails and revokes the family.
    const replay = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `refresh_token=${firstToken}`)
      .expect(401);
    expect(replay.body).toEqual({
      success: false,
      message: 'Invalid or expired refresh token',
    });
    expect(setCookiesFrom(replay)).toHaveLength(2);
    expect(
      setCookiesFrom(replay).every((value) => /=;/.test(value)),
    ).toBe(true);

    // The rotated token also stops working because its family was revoked.
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `refresh_token=${rotatedToken}`)
      .expect(401);
  });

  it('rejects missing, unknown and expired refresh tokens with cleared cookies', async () => {
    const missing = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .expect(401);
    expect(missing.body).toEqual({
      success: false,
      message: 'Invalid or expired refresh token',
    });
    expect(setCookiesFrom(missing)).toHaveLength(2);

    const unknown = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', 'refresh_token=not-a-real-token')
      .expect(401);
    expect(unknown.body).toEqual({
      success: false,
      message: 'Invalid or expired refresh token',
    });

    const { refreshToken } = await login();
    await prisma.refreshToken.update({
      where: { tokenHash: hashRefreshToken(refreshToken) },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', allowedOrigin)
      .set('Cookie', `refresh_token=${refreshToken}`)
      .expect(401);
  });

  it('rejects refresh requests without a trusted Origin/Referer', async () => {
    const { refreshToken } = await login();

    const missingOrigin = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${refreshToken}`)
      .expect(403);
    expect(missingOrigin.body).toEqual({
      success: false,
      message: 'Request origin is not allowed',
    });
    expect(setCookiesFrom(missingOrigin)).toHaveLength(0);

    const disallowed = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${refreshToken}`)
      .set('Origin', 'http://evil.example')
      .expect(403);
    expect(disallowed.body).toEqual({
      success: false,
      message: 'Request origin is not allowed',
    });
    expect(setCookiesFrom(disallowed)).toHaveLength(0);

    // The token is still valid after the rejected origin attempts.
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Referer', `${allowedOrigin}/dashboard`)
      .set('Cookie', `refresh_token=${refreshToken}`)
      .expect(200);
  });
});
