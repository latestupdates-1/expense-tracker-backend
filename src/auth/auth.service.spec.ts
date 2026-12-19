import { ConflictException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { DateFormat, Prisma } from '../generated/prisma/client.js';
import { DefaultCategoriesService } from '../categories/default-categories.service.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AuthService,
  hashRefreshToken,
  PASSWORD_HASH_OPTIONS,
} from './auth.service.js';
import { AuthRateLimiter } from './auth-rate-limiter.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';

describe('AuthService', () => {
  const input = {
    name: '  Ngabo Oreste  ',
    email: '  Oreste@Example.COM  ',
    password: 'SecurePassword123!',
  } as RegisterDto;

  const loginInput = {
    email: '  Oreste@Example.COM  ',
    password: 'SecurePassword123!',
  } as LoginDto;

  const publicUser = {
    id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    name: 'Ngabo Oreste',
    email: 'oreste@example.com',
    createdAt: new Date('2026-12-17T12:00:00.000Z'),
  };

  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    refreshToken: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let jwtService: { signAsync: ReturnType<typeof vi.fn> };
  let defaultCategoriesService: {
    createDefaultsForUser: ReturnType<typeof vi.fn>;
  };
  let configService: { get: ReturnType<typeof vi.fn> };
  let emailService: {
    sendEmailInBackground: ReturnType<typeof vi.fn>;
    sendEmail: ReturnType<typeof vi.fn>;
  };
  let rateLimiter: AuthRateLimiter;
  let service: AuthService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      refreshToken: {
        create: vi.fn().mockResolvedValue({}),
        findUnique: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    );
    jwtService = {
      signAsync: vi.fn().mockResolvedValue('signed.jwt.token'),
    };
    defaultCategoriesService = {
      createDefaultsForUser: vi.fn().mockResolvedValue(14),
    };
    configService = { get: vi.fn().mockReturnValue(undefined) };
    emailService = {
      sendEmailInBackground: vi.fn(),
      sendEmail: vi.fn().mockResolvedValue({ messageId: 'message-id' }),
    };
    rateLimiter = new AuthRateLimiter();
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      defaultCategoriesService as unknown as DefaultCategoriesService,
      configService as unknown as ConfigService,
      emailService as unknown as EmailService,
      rateLimiter,
    );
  });

  describe('register', () => {
    it('normalizes input, hashes the password and returns only sanitized fields', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(publicUser);

      const result = await service.register(input);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'oreste@example.com' },
        select: { id: true },
      });

      expect(prisma.user.create).toHaveBeenCalledTimes(1);
      const createArgs = prisma.user.create.mock.calls[0][0] as {
        data: { name: string; email: string; password: string };
        select: Record<string, boolean>;
      };
      expect(createArgs.data.name).toBe('Ngabo Oreste');
      expect(createArgs.data.email).toBe('oreste@example.com');
      expect(createArgs.data.password).not.toBe(input.password);
      expect(createArgs.data.password).toMatch(
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
      );
      await expect(
        verify(createArgs.data.password, input.password),
      ).resolves.toBe(true);
      expect(createArgs.select).toEqual({
        id: true,
        name: true,
        email: true,
        createdAt: true,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(
        defaultCategoriesService.createDefaultsForUser,
      ).toHaveBeenCalledTimes(1);
      expect(
        defaultCategoriesService.createDefaultsForUser,
      ).toHaveBeenCalledWith(publicUser.id, prisma);
      expect(result).toEqual({ user: publicUser });
      expect(Object.keys(result.user).sort()).toEqual([
        'createdAt',
        'email',
        'id',
        'name',
      ]);
      expect(result).not.toHaveProperty('password');
    });

    it('propagates a default-category failure so the registration transaction rolls back', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(publicUser);
      const seedError = new Error('default category insert failed');
      defaultCategoriesService.createDefaultsForUser.mockRejectedValue(
        seedError,
      );

      await expect(service.register(input)).rejects.toBe(seedError);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(
        defaultCategoriesService.createDefaultsForUser,
      ).toHaveBeenCalledWith(publicUser.id, prisma);
      // A caught transaction error must never be mistaken for an email conflict.
      await expect(service.register(input)).rejects.not.toBeInstanceOf(
        ConflictException,
      );
    });

    it('rejects an already registered email without creating a user', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing-user-id' });

      const error = await service
        .register(input)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(error).toMatchObject({
        message: 'Email is already registered',
        status: 409,
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('maps a concurrent unique-constraint conflict to 409', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Unique constraint failed on the fields: (`email`)',
          { code: 'P2002', clientVersion: '7.10.1' },
        ),
      );

      await expect(service.register(input)).rejects.toMatchObject({
        message: 'Email is already registered',
        status: 409,
      });
    });

    it('does not swallow unexpected database errors', async () => {
      const dbError = new Error(
        'connect ECONNREFUSED postgresql://postgres:secret@localhost/db',
      );
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(dbError);

      await expect(service.register(input)).rejects.toBe(dbError);
      expect(emailService.sendEmailInBackground).not.toHaveBeenCalled();
    });

    it('attempts exactly one welcome email after a committed registration', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(publicUser);

      await service.register(input);

      expect(emailService.sendEmailInBackground).toHaveBeenCalledTimes(1);
      const email = emailService.sendEmailInBackground.mock.calls[0][0] as {
        to: string;
        subject: string;
        html: string;
        text: string;
        templateName: string;
      };
      expect(email.to).toBe(publicUser.email);
      expect(email.templateName).toBe('welcome');
      expect(email.subject).toBe('Welcome to My Finance');
      expect(email.html).toContain('Hi Ngabo,');
      expect(email.html).toContain('http://localhost:3001/login');
      expect(email.text).toContain('Hi Ngabo,');
      expect(email.text).toContain('http://localhost:3001/login');
    });

    it('does not attempt a welcome email when registration fails', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(publicUser);
      defaultCategoriesService.createDefaultsForUser.mockRejectedValue(
        new Error('default category insert failed'),
      );

      await expect(service.register(input)).rejects.toThrow();
      expect(emailService.sendEmailInBackground).not.toHaveBeenCalled();
    });

    it('does not attempt a welcome email for an already registered email', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing-user-id' });

      await expect(service.register(input)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(emailService.sendEmailInBackground).not.toHaveBeenCalled();
    });

    it('keeps the same registration result when the email service throws', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(publicUser);
      emailService.sendEmailInBackground.mockImplementation(() => {
        throw new Error('SMTP is down');
      });

      await expect(service.register(input)).resolves.toEqual({
        user: publicUser,
      });
      expect(emailService.sendEmailInBackground).toHaveBeenCalledTimes(1);
    });

    it('does not wait for a slow welcome email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(publicUser);
      emailService.sendEmailInBackground.mockReturnValue(
        new Promise(() => {
          // Never settles: a blocking implementation would hang this test.
        }),
      );

      await expect(service.register(input)).resolves.toEqual({
        user: publicUser,
      });
    });
  });

  describe('login', () => {
    const storedUser = {
      id: publicUser.id,
      name: publicUser.name,
      email: publicUser.email,
      password: '',
      currency: 'RWF',
      countryCode: 'RW',
      dateFormat: DateFormat.DD_MM_YYYY,
      onboardingCompleted: true,
    };

    beforeEach(async () => {
      storedUser.password = await hash(input.password, PASSWORD_HASH_OPTIONS);
      // These legacy tests cover the direct-login opt-out. Default OTP
      // behavior is covered in auth-otp.service.spec.ts.
      configService.get.mockImplementation((key: string) =>
        key === 'OTP_REQUIRED' ? 'false' : undefined,
      );
    });

    it('verifies the password, signs a sub-only token, stores a hashed refresh token and returns sanitized user data', async () => {
      prisma.user.findUnique.mockResolvedValue(storedUser);

      const result = await service.login(loginInput, {
        ip: '203.0.113.10',
        userAgent: null,
      });

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'oreste@example.com' },
        select: {
          id: true,
          name: true,
          email: true,
          password: true,
          currency: true,
          countryCode: true,
          dateFormat: true,
          onboardingCompleted: true,
        },
      });
      expect(jwtService.signAsync).toHaveBeenCalledTimes(1);
      expect(jwtService.signAsync).toHaveBeenCalledWith({ sub: storedUser.id });
      expect(result).toEqual({
        kind: 'authenticated',
        user: {
          id: storedUser.id,
          name: storedUser.name,
          email: storedUser.email,
          currency: 'RWF',
          countryCode: 'RW',
          dateFormat: DateFormat.DD_MM_YYYY,
          onboardingCompleted: true,
        },
        accessToken: 'signed.jwt.token',
        refreshToken: expect.any(String),
      });
      expect(result.refreshToken.length).toBeGreaterThanOrEqual(32);
      expect(result.user).not.toHaveProperty('password');
      expect(result).not.toHaveProperty('password');

      // Only the hash is stored, never the raw refresh token.
      expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
      const createArgs = prisma.refreshToken.create.mock.calls[0][0] as {
        data: {
          tokenHash: string;
          familyId: string;
          userId: string;
          expiresAt: Date;
        };
      };
      expect(createArgs.data.tokenHash).toBe(
        hashRefreshToken(result.refreshToken),
      );
      expect(createArgs.data.tokenHash).not.toBe(result.refreshToken);
      expect(createArgs.data.userId).toBe(storedUser.id);
      expect(createArgs.data.familyId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(createArgs.data.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    it('rejects an incorrect password with a generic 401 and does not sign a token', async () => {
      prisma.user.findUnique.mockResolvedValue(storedUser);

      const error = await service
        .login(
          {
            email: loginInput.email,
            password: 'WrongPassword123!',
          } as LoginDto,
          { ip: '203.0.113.10', userAgent: null },
        )
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(error).toMatchObject({
        message: 'Invalid email or password',
        status: 401,
      });
      expect(jwtService.signAsync).not.toHaveBeenCalled();
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown email with the same generic 401', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const error = await service
        .login(loginInput, { ip: '203.0.113.10', userAgent: null })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(error).toMatchObject({
        message: 'Invalid email or password',
        status: 401,
      });
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('rejects a malformed stored hash with the same generic 401', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...storedUser,
        password: 'not-a-valid-hash',
      });

      await expect(
        service.login(loginInput, { ip: '203.0.113.10', userAgent: null }),
      ).rejects.toMatchObject({
        message: 'Invalid email or password',
        status: 401,
      });
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    const familyId = '8b1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
    const sessionUser = {
      id: publicUser.id,
      name: publicUser.name,
      email: publicUser.email,
      currency: 'RWF',
      countryCode: 'RW',
      dateFormat: DateFormat.DD_MM_YYYY,
      onboardingCompleted: true,
    };
    const rawToken = 'raw-refresh-token-value';
    const storedToken = {
      id: 'token-row-id',
      userId: sessionUser.id,
      familyId,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: sessionUser,
    };

    it('rotates a valid token, revokes the old row and issues new tokens', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(storedToken);

      const result = await service.refresh(rawToken);

      expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tokenHash: hashRefreshToken(rawToken) },
        }),
      );
      expect(jwtService.signAsync).toHaveBeenCalledWith({ sub: sessionUser.id });
      expect(result).toEqual({
        user: sessionUser,
        accessToken: 'signed.jwt.token',
        refreshToken: expect.any(String),
      });
      expect(result.refreshToken).not.toBe(rawToken);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: storedToken.id, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      const created = prisma.refreshToken.create.mock.calls[0][0] as {
        data: {
          tokenHash: string;
          familyId: string;
          userId: string;
          expiresAt: Date;
        };
      };
      expect(created.data.tokenHash).toBe(hashRefreshToken(result.refreshToken));
      expect(created.data.familyId).toBe(familyId);
      expect(created.data.userId).toBe(sessionUser.id);
      expect(created.data.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    it('rejects an unknown token with 401', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);

      await expect(service.refresh(rawToken)).rejects.toMatchObject({
        message: 'Invalid or expired refresh token',
        status: 401,
      });
      expect(jwtService.signAsync).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects an empty token with 401', async () => {
      await expect(service.refresh('')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(prisma.refreshToken.findUnique).not.toHaveBeenCalled();
    });

    it('revokes the whole family when a rotated token is replayed', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        ...storedToken,
        revokedAt: new Date(),
      });

      await expect(service.refresh(rawToken)).rejects.toMatchObject({
        message: 'Invalid or expired refresh token',
        status: 401,
      });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('rejects an expired token with 401', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        ...storedToken,
        expiresAt: new Date(Date.now() - 1_000),
      });

      await expect(service.refresh(rawToken)).rejects.toMatchObject({
        message: 'Invalid or expired refresh token',
        status: 401,
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('treats a lost rotation race as reuse and revokes the family', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(storedToken);
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.refresh(rawToken)).rejects.toMatchObject({
        message: 'Invalid or expired refresh token',
        status: 401,
      });
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe('logout', () => {
    it('revokes the refresh-token family of the presented token', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        familyId: 'family-id',
      });

      await service.logout('raw-refresh-token');

      expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { tokenHash: hashRefreshToken('raw-refresh-token') },
        select: { familyId: true },
      });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'family-id', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('is a no-op for a missing or unknown token', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);

      await service.logout(null);
      expect(prisma.refreshToken.findUnique).not.toHaveBeenCalled();

      await service.logout('unknown-token');
      expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
    });
  });
});
