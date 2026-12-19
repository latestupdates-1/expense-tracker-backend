import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AuthModule } from './../src/auth/auth.module.js';
import { PASSWORD_HASH_OPTIONS } from './../src/auth/auth.service.js';
import type { AuthenticatedUser } from './../src/auth/auth.types.js';
import { CurrentUser } from './../src/auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from './../src/auth/guards/jwt-auth.guard.js';
import { configureApp } from './../src/config/app.config.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@auth-me-e2e.example';
const TEST_PASSWORD = 'SecurePassword123!';
const primaryEmail = `primary${TEST_EMAIL_DOMAIN}`;
const deletedEmail = `deleted${TEST_EMAIL_DOMAIN}`;

@Controller('test-current-user')
class TestCurrentUserController {
  @Get()
  @UseGuards(JwtAuthGuard)
  whoAmI(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentUser('id') userId: string,
  ) {
    return { user, userId };
  }

  @Get('unguarded')
  unguarded(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }
}

function accessTokenFrom(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const cookies = header ? (Array.isArray(header) ? header : [header]) : [];
  const cookie = cookies.find((value) => value.startsWith('access_token='));
  if (!cookie) {
    throw new Error('access_token cookie not found');
  }
  return decodeURIComponent(cookie.split(';')[0].slice('access_token='.length));
}

describe('GET /auth/me and CurrentUser (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let jwtSecret: string;
  let primaryUser: {
    id: string;
    name: string;
    email: string;
    currency: string | null;
    countryCode: string | null;
    dateFormat: string;
    onboardingCompleted: boolean;
  };
  let deletedUser: { id: string; name: string; email: string };

  const loginCookie = async (email: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    return `access_token=${accessTokenFrom(response)}`;
  };

  beforeAll(async () => {
    vi.stubEnv('OTP_REQUIRED', 'false');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [TestCurrentUserController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);
    jwtSecret = app.get(ConfigService).getOrThrow<string>('JWT_SECRET');

    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    const passwordHash = await hash(TEST_PASSWORD, PASSWORD_HASH_OPTIONS);
    primaryUser = await prisma.user.create({
      data: {
        name: 'Ngabo Oreste',
        email: primaryEmail,
        password: passwordHash,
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
    deletedUser = await prisma.user.create({
      data: {
        name: 'Deleted Account',
        email: deletedEmail,
        password: passwordHash,
      },
      select: { id: true, name: true, email: true },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    vi.unstubAllEnvs();
    await app.close();
  });

  describe('GET /auth/me', () => {
    it('returns the sanitized authenticated user for a valid cookie', async () => {
      const cookie = await loginCookie(primaryEmail);

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', cookie)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Authenticated user retrieved successfully',
        data: { user: primaryUser },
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
      expect(response.text).not.toContain(TEST_PASSWORD);
      expect(response.text).not.toContain(cookie);
    });

    it('ignores client-supplied user identifiers', async () => {
      const cookie = await loginCookie(primaryEmail);

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .query({
          userId: deletedUser.id,
          id: deletedUser.id,
          sub: deletedUser.id,
        })
        .set('Cookie', cookie)
        .expect(200);

      expect(response.body.data.user).toEqual(primaryUser);
    });

    it('rejects a missing token', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('rejects malformed and invalid tokens', async () => {
      const malformed = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', 'access_token=not.a.jwt')
        .expect(401);
      expect(malformed.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const forgedToken = await new JwtService({
        secret: 'a-different-secret-that-should-not-verify-tokens-123',
      }).signAsync({ sub: primaryUser.id });
      const forged = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `access_token=${forgedToken}`)
        .expect(401);
      expect(forged.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const validSignatureInvalidSub = jwtService.sign({
        sub: 'not-a-uuid',
      });
      const badSub = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `access_token=${validSignatureInvalidSub}`)
        .expect(401);
      expect(badSub.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const missingSub = jwtService.sign({});
      const noSub = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `access_token=${missingSub}`)
        .expect(401);
      expect(noSub.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const wrongAlgorithm = new JwtService({
        secret: jwtSecret,
        signOptions: { algorithm: 'HS512' },
      }).sign({ sub: primaryUser.id });
      const disallowedAlgorithm = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `access_token=${wrongAlgorithm}`)
        .expect(401);
      expect(disallowedAlgorithm.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('rejects an expired token', async () => {
      const expiredToken = new JwtService({ secret: jwtSecret }).sign({
        sub: primaryUser.id,
        exp: Math.floor(Date.now() / 1_000) - 60,
      });

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `access_token=${expiredToken}`)
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
      expect(response.text).not.toContain(primaryUser.email);
    });

    it('rejects a token whose user no longer exists without leaking details', async () => {
      const cookie = await loginCookie(deletedEmail);
      await prisma.user.delete({ where: { id: deletedUser.id } });

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', cookie)
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
      expect(response.text).not.toContain(deletedEmail);
      expect(response.text).not.toContain('Deleted Account');
    });
  });

  describe('@CurrentUser decorator', () => {
    it('injects the sanitized user and requested fields on a guarded route', async () => {
      const cookie = await loginCookie(primaryEmail);

      const response = await request(app.getHttpServer())
        .get('/api/v1/test-current-user')
        .set('Cookie', cookie)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Request completed successfully',
        data: { user: primaryUser, userId: primaryUser.id },
      });
      expect(response.text).not.toMatch(/password|\$argon2id\$/i);
    });

    it('fails closed when used on an unguarded route', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/test-current-user/unguarded')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });
  });
});
