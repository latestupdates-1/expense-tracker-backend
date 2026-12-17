import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { verify } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/config/app.config.js';
import { Prisma } from './../src/generated/prisma/client.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@auth-e2e.example';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Auth registration (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const validPayload = {
    name: '  Ngabo Oreste  ',
    email: '  Oreste@Auth-E2E.Example  ',
    password: 'SecurePassword123!',
  };
  const normalizedEmail = 'oreste@auth-e2e.example';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
  });

  afterEach(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    await app.close();
  });

  it('registers a user, normalizes input and returns a sanitized response', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(validPayload)
      .expect(201);

    expect(response.body).toEqual({
      success: true,
      message: 'Account created successfully',
      data: {
        user: {
          id: expect.stringMatching(UUID_PATTERN),
          name: 'Ngabo Oreste',
          email: normalizedEmail,
          createdAt: expect.any(String),
        },
      },
    });

    const { user } = response.body.data as {
      user: { id: string; createdAt: string };
    };
    expect(Object.keys(user).sort()).toEqual([
      'createdAt',
      'email',
      'id',
      'name',
    ]);
    expect(response.text).not.toContain(validPayload.password);
    expect(response.text).not.toMatch(/password|\$argon2id\$/i);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { email: normalizedEmail },
    });
    expect(stored.id).toBe(user.id);
    expect(stored.name).toBe('Ngabo Oreste');
    expect(stored.email).toBe(normalizedEmail);
    expect(stored.password).not.toBe(validPayload.password);
    expect(stored.password).not.toContain(validPayload.password);
    expect(stored.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(verify(stored.password, validPayload.password)).resolves.toBe(
      true,
    );
    expect(user.createdAt).toBe(stored.createdAt.toISOString());
  });

  it('returns 409 for a duplicate email regardless of case', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(validPayload)
      .expect(201);

    const duplicate = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Another Name',
        email: 'ORESTE@AUTH-E2E.EXAMPLE',
        password: 'AnotherPassword123!',
      })
      .expect(409);

    expect(duplicate.body).toEqual({
      success: false,
      message: 'Email is already registered',
    });
    expect(duplicate.body).not.toHaveProperty('errors');
    await expect(
      prisma.user.count({ where: { email: normalizedEmail } }),
    ).resolves.toBe(1);
  });

  it('allows exactly one of two concurrent registrations for the same email', async () => {
    const email = `race${TEST_EMAIL_DOMAIN}`;
    const payload = {
      name: 'Race Condition',
      email,
      password: 'SecurePassword123!',
    };

    const [first, second] = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/register').send(payload),
      request(app.getHttpServer()).post('/api/v1/auth/register').send(payload),
    ]);

    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const rejected = first.status === 409 ? first : second;
    expect(rejected.body).toEqual({
      success: false,
      message: 'Email is already registered',
    });
    await expect(prisma.user.count({ where: { email } })).resolves.toBe(1);
  });

  it('rejects an invalid email with a field-level error', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ ...validPayload, email: 'not-an-email' })
      .expect(400);

    expect(response.body).toEqual({
      success: false,
      message: 'Validation failed',
      errors: expect.arrayContaining([
        {
          field: 'email',
          message: 'Please provide a valid email address',
        },
      ]),
    });
    await expect(
      prisma.user.count({ where: { email: { endsWith: TEST_EMAIL_DOMAIN } } }),
    ).resolves.toBe(0);
  });

  it('rejects missing fields', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({})
      .expect(400);

    expect(response.body.success).toBe(false);
    expect(response.body.message).toBe('Validation failed');
    const fields = (
      response.body.errors as Array<{ field: string; message: string }>
    ).map((error) => error.field);
    expect(fields).toEqual(
      expect.arrayContaining(['name', 'email', 'password']),
    );
  });

  it.each([
    ['too short', 'Short1!', 'Password must be at least 8 characters long'],
    [
      'too long',
      `Aa1!${'a'.repeat(128)}`,
      'Password must not exceed 128 characters',
    ],
    [
      'without uppercase',
      'lowercase123!',
      'Password must contain at least one uppercase letter',
    ],
    [
      'without lowercase',
      'UPPERCASE123!',
      'Password must contain at least one lowercase letter',
    ],
    [
      'without a number',
      'NoNumbersHere!',
      'Password must contain at least one number',
    ],
    [
      'without a special character',
      'NoSpecial12345',
      'Password must contain at least one special character',
    ],
  ])('rejects a weak password (%s)', async (_label, password, message) => {
    const email = `weak-password${TEST_EMAIL_DOMAIN}`;
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Weak Password', email, password })
      .expect(400);

    expect(response.body).toEqual({
      success: false,
      message: 'Validation failed',
      errors: expect.arrayContaining([{ field: 'password', message }]),
    });
    await expect(prisma.user.count({ where: { email } })).resolves.toBe(0);
  });

  it('rejects unexpected properties instead of ignoring them', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ ...validPayload, role: 'admin' })
      .expect(400);

    expect(response.body).toEqual({
      success: false,
      message: 'Validation failed',
      errors: [{ field: 'role', message: 'property role should not exist' }],
    });
    await expect(
      prisma.user.count({ where: { email: { endsWith: TEST_EMAIL_DOMAIN } } }),
    ).resolves.toBe(0);
  });

  it('enforces name and email length limits', async () => {
    const shortName = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        ...validPayload,
        name: ' A ',
        email: `short-name${TEST_EMAIL_DOMAIN}`,
      })
      .expect(400);
    expect(shortName.body.errors).toContainEqual({
      field: 'name',
      message: 'Name must be at least 2 characters long',
    });

    const longName = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        ...validPayload,
        name: 'a'.repeat(101),
        email: `long-name${TEST_EMAIL_DOMAIN}`,
      })
      .expect(400);
    expect(longName.body.errors).toContainEqual({
      field: 'name',
      message: 'Name must not exceed 100 characters',
    });

    const longEmail = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        ...validPayload,
        email: `${'a'.repeat(240)}${TEST_EMAIL_DOMAIN}`,
      })
      .expect(400);
    expect(longEmail.body.errors).toContainEqual({
      field: 'email',
      message: 'Email must not exceed 255 characters',
    });
  });
});

describe('Auth registration database failure handling (e2e)', () => {
  let app: INestApplication<App>;
  let userMock: {
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  let categoryMock: { createMany: ReturnType<typeof vi.fn> };
  let errorSpy: ReturnType<typeof vi.spyOn>;

  const payload = {
    name: 'Failure Case',
    email: `failure${TEST_EMAIL_DOMAIN}`,
    password: 'SecurePassword123!',
  };

  beforeAll(async () => {
    errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    userMock = {
      findUnique: vi.fn(),
      create: vi.fn(),
    };
    categoryMock = { createMany: vi.fn() };
    const prismaMock = {
      user: userMock,
      category: categoryMock,
      $transaction: vi.fn((callback: (tx: unknown) => Promise<unknown>) =>
        callback(prismaMock),
      ),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
  });

  beforeEach(() => {
    userMock.findUnique.mockReset().mockResolvedValue(null);
    userMock.create.mockReset();
    categoryMock.createMany.mockReset();
  });

  it('returns a generic 500 without exposing database details', async () => {
    userMock.create.mockRejectedValue(
      new Error(
        'connect ECONNREFUSED postgresql://postgres:super-secret@localhost:5432/expense_tracker',
      ),
    );

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(payload)
      .expect(500);

    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error',
    });
    expect(response.text).not.toContain('postgresql://');
    expect(response.text).not.toContain('super-secret');
    expect(response.text).not.toContain('ECONNREFUSED');
    expect(response.text).not.toContain('stack');
  });

  it('returns 409 for a unique-constraint conflict raised during create', async () => {
    userMock.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`email`)',
        { code: 'P2002', clientVersion: '7.10.1' },
      ),
    );

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(payload)
      .expect(409);

    expect(response.body).toEqual({
      success: false,
      message: 'Email is already registered',
    });
    expect(response.text).not.toContain('Unique constraint');
  });

  afterAll(async () => {
    await app.close();
    errorSpy.mockRestore();
  });
});
