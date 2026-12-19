import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  INestApplication,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import type { Request } from 'express';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AuthModule } from './../src/auth/auth.module.js';
import { PASSWORD_HASH_OPTIONS } from './../src/auth/auth.service.js';
import type {
  AuthenticatedUser,
  JwtPayload,
} from './../src/auth/auth.types.js';
import { JwtAuthGuard } from './../src/auth/guards/jwt-auth.guard.js';
import { configureApp } from './../src/config/app.config.js';
import { parseDurationToSeconds } from './../src/config/duration.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@auth-login-e2e.example';
const TEST_EMAIL = `user${TEST_EMAIL_DOMAIN}`;
const TEST_PASSWORD = 'SecurePassword123!';

@Controller('test-protected')
class TestProtectedController {
  @Get()
  @UseGuards(JwtAuthGuard)
  getProtected(@Req() request: Request & { user: AuthenticatedUser }) {
    return { user: request.user };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  postProtected(@Req() request: Request & { user: AuthenticatedUser }) {
    return { user: request.user };
  }
}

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

function refreshTokenFrom(response: request.Response): string {
  const cookie = setCookiesFrom(response).find((value) =>
    value.startsWith('refresh_token='),
  );
  if (!cookie) {
    throw new Error('refresh_token cookie not found');
  }
  return decodeURIComponent(cookie.split(';')[0].slice('refresh_token='.length));
}

describe('Auth login and JWT issuance (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let allowedOrigin: string;
  let expectedExpiresInSeconds: number;
  let expectedRefreshExpiresInSeconds: number;
  let seededUser: {
    id: string;
    name: string;
    email: string;
    currency: string | null;
    countryCode: string | null;
    dateFormat: string;
    onboardingCompleted: boolean;
  };

  beforeAll(async () => {
    // Legacy suite covers direct-login mode; OTP flow has its own e2e suite.
    vi.stubEnv('OTP_REQUIRED', 'false');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [TestProtectedController],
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
    expectedExpiresInSeconds = parseDurationToSeconds(
      configService.getOrThrow<string>('JWT_EXPIRES_IN'),
    );
    expectedRefreshExpiresInSeconds = parseDurationToSeconds(
      configService.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d',
    );

    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    seededUser = await prisma.user.create({
      data: {
        name: 'Ngabo Oreste',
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

  describe('POST /auth/login', () => {
    it('logs in with valid credentials, sets the cookie and returns sanitized user data', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', allowedOrigin)
        .send({
          email: '  User@Auth-Login-E2E.Example  ',
          password: TEST_PASSWORD,
        })
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Login successful',
        data: {
          user: {
            id: seededUser.id,
            name: seededUser.name,
            email: TEST_EMAIL,
            currency: null,
            countryCode: null,
            dateFormat: 'DD_MM_YYYY',
            onboardingCompleted: false,
          },
        },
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
      expect(response.body).not.toHaveProperty('accessToken');
      expect(response.body).not.toHaveProperty('token');
      expect(response.text).not.toContain(TEST_PASSWORD);
      expect(response.text).not.toContain('password');

      expect(response.headers['access-control-allow-origin']).toBe(
        allowedOrigin,
      );
      expect(response.headers['access-control-allow-credentials']).toBe('true');

      const cookies = setCookiesFrom(response);
      expect(cookies).toHaveLength(2);
      const cookie = cookies.find((value) => value.startsWith('access_token='));
      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/^access_token=[^;]+;/);
      expect(cookie).toContain('Max-Age=' + expectedExpiresInSeconds);
      expect(cookie).toContain('Path=/');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).not.toContain('Secure');

      const refreshCookie = cookies.find((value) =>
        value.startsWith('refresh_token='),
      );
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie).toMatch(/^refresh_token=[^;]+;/);
      expect(refreshCookie).toContain(
        'Max-Age=' + expectedRefreshExpiresInSeconds,
      );
      expect(refreshCookie).toContain('Path=/api/v1/auth');
      expect(refreshCookie).toContain('HttpOnly');
      expect(refreshCookie).toContain('SameSite=Lax');
      expect(refreshCookie).not.toContain('Secure');

      const token = accessTokenFrom(response);
      const refreshToken = refreshTokenFrom(response);
      expect(response.text).not.toContain(token);
      expect(response.text).not.toContain(refreshToken);
      expect(token.split('.')).toHaveLength(3);

      const payload = await jwtService.verifyAsync<JwtPayload>(token);
      expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sub']);
      expect(payload.sub).toBe(seededUser.id);
      expect(payload.exp! - payload.iat!).toBe(expectedExpiresInSeconds);
      expect(payload).not.toHaveProperty('email');
      expect(payload).not.toHaveProperty('name');
      expect(payload).not.toHaveProperty('password');

      const wrongSecretJwt = new JwtService({
        secret: 'a-different-secret-that-should-not-verify-tokens-123',
      });
      await expect(wrongSecretJwt.verifyAsync(token)).rejects.toThrow();
    });

    it('returns the same generic 401 and no cookie for an incorrect password', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: TEST_EMAIL, password: 'WrongPassword123!' })
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Invalid email or password',
      });
      expect(response.body).not.toHaveProperty('errors');
      expect(setCookiesFrom(response)).toHaveLength(0);
      expect(response.text).not.toContain(TEST_PASSWORD);
      expect(response.text).not.toContain('WrongPassword123!');
      expect(response.text).not.toContain('$argon2id$');
    });

    it('returns the same generic 401 for an unknown email', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: `unknown${TEST_EMAIL_DOMAIN}`,
          password: TEST_PASSWORD,
        })
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Invalid email or password',
      });
      expect(setCookiesFrom(response)).toHaveLength(0);
      expect(response.text).not.toContain(TEST_PASSWORD);
    });

    it('rejects missing credentials', async () => {
      const empty = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({})
        .expect(400);
      expect(empty.body).toMatchObject({
        success: false,
        message: 'Validation failed',
      });
      const fields = (
        empty.body.errors as Array<{ field: string; message: string }>
      ).map((error) => error.field);
      expect(fields).toEqual(expect.arrayContaining(['email', 'password']));
      expect(setCookiesFrom(empty)).toHaveLength(0);

      const missingPassword = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: TEST_EMAIL })
        .expect(400);
      expect(missingPassword.body.errors).toContainEqual({
        field: 'password',
        message: 'Password is required',
      });
      expect(setCookiesFrom(missingPassword)).toHaveLength(0);

      const missingEmail = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ password: TEST_PASSWORD })
        .expect(400);
      expect(
        (
          missingEmail.body.errors as Array<{ field: string; message: string }>
        ).some((error) => error.field === 'email'),
      ).toBe(true);
      expect(setCookiesFrom(missingEmail)).toHaveLength(0);
    });

    it('rejects an invalid email and unexpected properties', async () => {
      const invalidEmail = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'not-an-email', password: TEST_PASSWORD })
        .expect(400);
      expect(invalidEmail.body.errors).toContainEqual({
        field: 'email',
        message: 'Please provide a valid email address',
      });

      const extraProperty = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: TEST_EMAIL, password: TEST_PASSWORD, rememberMe: true })
        .expect(400);
      expect(extraProperty.body.errors).toEqual([
        {
          field: 'rememberMe',
          message: 'property rememberMe should not exist',
        },
      ]);
      expect(setCookiesFrom(extraProperty)).toHaveLength(0);
    });
  });

  describe('JWT cookie verification with JwtAuthGuard', () => {
    const loginForCookie = async (): Promise<string> => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: TEST_EMAIL, password: TEST_PASSWORD })
        .expect(200);
      return `access_token=${accessTokenFrom(response)}`;
    };

    it('accepts a valid cookie and attaches the sanitized identity to the request', async () => {
      const cookie = await loginForCookie();

      const response = await request(app.getHttpServer())
        .get('/api/v1/test-protected')
        .set('Cookie', cookie)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Request completed successfully',
        data: { user: seededUser },
      });
    });

    it('rejects requests without a token or with an invalid token', async () => {
      const noToken = await request(app.getHttpServer())
        .get('/api/v1/test-protected')
        .expect(401);
      expect(noToken.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const invalidToken = await request(app.getHttpServer())
        .get('/api/v1/test-protected')
        .set('Cookie', 'access_token=not.a.valid.jwt')
        .expect(401);
      expect(invalidToken.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const wrongSecretToken = await new JwtService({
        secret: 'wrong-secret-used-to-sign-an-invalid-token-123456',
      }).signAsync({ sub: seededUser.id });
      const forged = await request(app.getHttpServer())
        .get('/api/v1/test-protected')
        .set('Cookie', `access_token=${wrongSecretToken}`)
        .expect(401);
      expect(forged.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('rejects an expired JWT cookie', async () => {
      const expiredToken = new JwtService({
        secret: app.get(ConfigService).getOrThrow<string>('JWT_SECRET'),
      }).sign({
        sub: seededUser.id,
        exp: Math.floor(Date.now() / 1_000) - 60,
      });

      const response = await request(app.getHttpServer())
        .get('/api/v1/test-protected')
        .set('Cookie', `access_token=${expiredToken}`)
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('rejects state-changing requests without a trusted Origin/Referer', async () => {
      const cookie = await loginForCookie();

      const allowed = await request(app.getHttpServer())
        .post('/api/v1/test-protected')
        .set('Cookie', cookie)
        .set('Origin', allowedOrigin)
        .expect(200);
      expect(allowed.body.data).toEqual({ user: seededUser });

      const allowedReferer = await request(app.getHttpServer())
        .post('/api/v1/test-protected')
        .set('Cookie', cookie)
        .set('Referer', `${allowedOrigin}/login`)
        .expect(200);
      expect(allowedReferer.body.data).toEqual({ user: seededUser });

      const missingOrigin = await request(app.getHttpServer())
        .post('/api/v1/test-protected')
        .set('Cookie', cookie)
        .expect(403);
      expect(missingOrigin.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });

      const disallowedOrigin = await request(app.getHttpServer())
        .post('/api/v1/test-protected')
        .set('Cookie', cookie)
        .set('Origin', 'http://evil.example')
        .expect(403);
      expect(disallowedOrigin.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });
    });
  });
});
