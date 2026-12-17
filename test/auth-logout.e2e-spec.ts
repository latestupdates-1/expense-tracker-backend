import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PASSWORD_HASH_OPTIONS } from './../src/auth/auth.service.js';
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

function accessTokenFrom(response: request.Response): string {
  const cookie = setCookiesFrom(response).find((value) =>
    value.startsWith('access_token='),
  );
  if (!cookie) {
    throw new Error('access_token cookie not found');
  }
  return decodeURIComponent(cookie.split(';')[0].slice('access_token='.length));
}

describe('POST /auth/logout (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let allowedOrigin: string;
  let seededUser: { id: string; name: string; email: string };

  const loginCookie = async (): Promise<{ cookie: string; token: string }> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })
      .expect(200);
    const token = accessTokenFrom(response);
    return { cookie: `access_token=${token}`, token };
  };

  beforeAll(async () => {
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
      select: { id: true, name: true, email: true },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    await app.close();
  });

  it('clears the authentication cookie with matching attributes and returns a standard success response', async () => {
    const { cookie, token } = await loginCookie();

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
    expect(response.text).not.toContain(token);

    const cookies = setCookiesFrom(response);
    expect(cookies).toHaveLength(1);
    const cleared = cookies[0];
    expect(cleared).toMatch(/^access_token=;/);
    expect(cleared).toContain('Path=/');
    expect(cleared).toContain('HttpOnly');
    expect(cleared).toContain('SameSite=Lax');
    expect(cleared).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(cleared).not.toContain('Max-Age');
    expect(cleared).not.toContain('Secure');
    expect(cleared).not.toContain(token);

    const clearedCookie = 'access_token=';
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', clearedCookie)
      .expect(401);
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
    expect(setCookiesFrom(response)[0]).toMatch(/^access_token=;/);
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
    expect(setCookiesFrom(withoutCookie)[0]).toMatch(/^access_token=;/);

    const clearedCookie = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', 'access_token=')
      .expect(200);

    expect(clearedCookie.body).toEqual(withoutCookie.body);
    expect(setCookiesFrom(clearedCookie)[0]).toMatch(/^access_token=;/);
  });

  it('rejects missing or untrusted origins without clearing the cookie', async () => {
    const { cookie } = await loginCookie();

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
    const { cookie } = await loginCookie();

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', allowedOrigin)
      .set('Cookie', cookie)
      .expect(200);

    // Documented limitation: logout clears the browser cookie, but a copied
    // token remains valid until its exp claim because there is no denylist.
    const replayed = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(replayed.body.data.user).toEqual(seededUser);
  });
});
