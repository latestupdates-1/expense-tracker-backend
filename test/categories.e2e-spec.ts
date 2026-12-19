import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PASSWORD_HASH_OPTIONS } from './../src/auth/auth.service.js';
import {
  CATEGORY_ALREADY_EXISTS_MESSAGE,
  CATEGORY_NOT_FOUND_MESSAGE,
  CATEGORY_TYPE_IN_USE_MESSAGE,
} from './../src/categories/categories.service.js';
import { configureApp } from './../src/config/app.config.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@categories-e2e.example';
const TEST_PASSWORD = 'SecurePassword123!';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const userAEmail = `owner${TEST_EMAIL_DOMAIN}`;
const userBEmail = `other${TEST_EMAIL_DOMAIN}`;

function accessTokenFrom(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const cookies = header ? (Array.isArray(header) ? header : [header]) : [];
  const cookie = cookies.find((value) => value.startsWith('access_token='));
  if (!cookie) {
    throw new Error('access_token cookie not found');
  }
  return decodeURIComponent(cookie.split(';')[0].slice('access_token='.length));
}

describe('Categories (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let allowedOrigin: string;
  let userA: { id: string; name: string; email: string };
  let userB: { id: string; name: string; email: string };
  let cookieA: string;
  let cookieB: string;

  const loginCookie = async (email: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    return `access_token=${accessTokenFrom(response)}`;
  };

  const createCategory = (cookie: string, payload: Record<string, unknown>) => {
    return request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload);
  };

  const updateCategory = (
    cookie: string,
    id: string,
    payload: Record<string, unknown>,
  ) => {
    return request(app.getHttpServer())
      .patch(`/api/v1/categories/${id}`)
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload);
  };

  const deleteCategory = (cookie: string, id: string) => {
    return request(app.getHttpServer())
      .delete(`/api/v1/categories/${id}`)
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin);
  };

  const seedTransaction = (
    userId: string,
    categoryId: string,
    type: 'INCOME' | 'EXPENSE',
    description = 'Linked transaction',
  ) => {
    return prisma.transaction.create({
      data: {
        description,
        amount: '25.50',
        type,
        transactionDate: new Date('2026-12-01'),
        userId,
        categoryId,
      },
      select: { id: true },
    });
  };

  const deleteTestData = async (): Promise<void> => {
    const testUsers = { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } };
    // Transactions are deleted first: deleting a category only nulls their
    // categoryId, so they would otherwise survive the category cleanup.
    await prisma.transaction.deleteMany({ where: testUsers });
    await prisma.category.deleteMany({ where: testUsers });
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

    const passwordHash = await hash(TEST_PASSWORD, PASSWORD_HASH_OPTIONS);
    userA = await prisma.user.create({
      data: {
        name: 'Category Owner',
        email: userAEmail,
        password: passwordHash,
      },
      select: { id: true, name: true, email: true },
    });
    userB = await prisma.user.create({
      data: {
        name: 'Other User',
        email: userBEmail,
        password: passwordHash,
      },
      select: { id: true, name: true, email: true },
    });

    cookieA = await loginCookie(userAEmail);
    cookieB = await loginCookie(userBEmail);
  });

  beforeEach(async () => {
    await deleteTestData();
  });

  afterAll(async () => {
    await deleteTestData();
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    vi.unstubAllEnvs();
    await app.close();
  });

  describe('POST /categories', () => {
    it('creates a category owned by the authenticated user and returns sanitized data', async () => {
      const response = await createCategory(cookieA, {
        name: '  Food  ',
        description: '  Food and grocery expenses  ',
        type: 'EXPENSE',
      }).expect(201);

      expect(response.body).toEqual({
        success: true,
        message: 'Category created successfully',
        data: {
          category: {
            id: expect.stringMatching(UUID_PATTERN),
            name: 'Food',
            description: 'Food and grocery expenses',
            type: 'EXPENSE',
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
          },
        },
      });

      const category = response.body.data.category as { id: string };
      expect(Object.keys(category).sort()).toEqual([
        'createdAt',
        'description',
        'id',
        'name',
        'type',
        'updatedAt',
      ]);
      expect(category).not.toHaveProperty('userId');
      expect(response.text).not.toContain('password');

      const stored = await prisma.category.findUniqueOrThrow({
        where: { id: category.id },
      });
      expect(stored.userId).toBe(userA.id);
      expect(stored.name).toBe('Food');
      expect(stored.description).toBe('Food and grocery expenses');
      expect(stored.type).toBe('EXPENSE');
    });

    it('creates a category without a description', async () => {
      const response = await createCategory(cookieA, {
        name: 'Salary',
        type: 'INCOME',
      }).expect(201);

      expect(response.body.data.category).toMatchObject({
        name: 'Salary',
        description: null,
        type: 'INCOME',
      });
    });

    it('rejects a duplicate name and type for the same user with 409', async () => {
      await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);

      const duplicate = await createCategory(cookieA, {
        name: '  Food  ',
        type: 'EXPENSE',
      }).expect(409);

      expect(duplicate.body).toEqual({
        success: false,
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
      });
      await expect(
        prisma.category.count({
          where: { userId: userA.id, name: 'Food', type: 'EXPENSE' },
        }),
      ).resolves.toBe(1);
    });

    it('allows the same name with another type and for another user', async () => {
      await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);

      await createCategory(cookieA, {
        name: 'Food',
        type: 'INCOME',
      }).expect(201);

      const otherUserCreate = await createCategory(cookieB, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);

      expect(otherUserCreate.body.data.category).toMatchObject({
        name: 'Food',
        type: 'EXPENSE',
      });
      const otherUserCategory = otherUserCreate.body.data.category as {
        id: string;
      };
      await expect(
        prisma.category.findUniqueOrThrow({
          where: { id: otherUserCategory.id },
        }),
      ).resolves.toMatchObject({ userId: userB.id });
    });

    it('rejects an invalid category type', async () => {
      const response = await createCategory(cookieA, {
        name: 'Food',
        type: 'TRANSFER',
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'type',
            message: 'Type must be one of: INCOME, EXPENSE',
          },
        ]),
      });
      await expect(
        prisma.category.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('rejects a missing category name', async () => {
      const response = await createCategory(cookieA, {
        type: 'EXPENSE',
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          { field: 'name', message: 'Name must be a string' },
        ]),
      });
      await expect(
        prisma.category.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('rejects a client-supplied userId instead of using it for ownership', async () => {
      const response = await createCategory(cookieA, {
        name: 'Injected Owner',
        type: 'EXPENSE',
        userId: userB.id,
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          { field: 'userId', message: 'property userId should not exist' },
        ],
      });
      await expect(
        prisma.category.count({ where: { userId: userB.id } }),
      ).resolves.toBe(0);
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/categories')
        .set('Origin', allowedOrigin)
        .send({ name: 'Food', type: 'EXPENSE' })
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('requires a trusted Origin for state-changing requests', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/categories')
        .set('Cookie', cookieA)
        .send({ name: 'Food', type: 'EXPENSE' })
        .expect(403);

      expect(response.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });
    });
  });

  describe('GET /categories', () => {
    const seedCategories = async () => {
      await createCategory(cookieA, {
        name: 'Transport',
        type: 'EXPENSE',
      }).expect(201);
      await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      await createCategory(cookieA, {
        name: 'Allowance',
        type: 'INCOME',
      }).expect(201);
      await createCategory(cookieA, {
        name: 'Food',
        type: 'INCOME',
      }).expect(201);
      await createCategory(cookieB, {
        name: 'Other User Category',
        type: 'EXPENSE',
      }).expect(201);
    };

    it('returns only the authenticated user categories ordered alphabetically', async () => {
      await seedCategories();

      const response = await request(app.getHttpServer())
        .get('/api/v1/categories')
        .set('Cookie', cookieA)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Categories retrieved successfully');
      const categories = response.body.data.categories as Array<{
        name: string;
        type: string;
        userId?: string;
      }>;
      expect(
        categories.map((category) => [category.name, category.type]),
      ).toEqual([
        ['Allowance', 'INCOME'],
        // Same-name rows tie-break by the PostgreSQL enum order
        // (INCOME before EXPENSE).
        ['Food', 'INCOME'],
        ['Food', 'EXPENSE'],
        ['Transport', 'EXPENSE'],
      ]);
      expect(categories).toHaveLength(4);
      expect(categories.every((category) => !('userId' in category))).toBe(
        true,
      );
      expect(response.text).not.toContain('Other User Category');
      expect(response.text).not.toContain(userA.id);
      expect(response.text).not.toContain(userB.id);
    });

    it('filters by category type while keeping user scoping', async () => {
      await seedCategories();

      const expense = await request(app.getHttpServer())
        .get('/api/v1/categories?type=EXPENSE')
        .set('Cookie', cookieA)
        .expect(200);
      expect(
        (
          expense.body.data.categories as Array<{ name: string; type: string }>
        ).map((category) => [category.name, category.type]),
      ).toEqual([
        ['Food', 'EXPENSE'],
        ['Transport', 'EXPENSE'],
      ]);

      const income = await request(app.getHttpServer())
        .get('/api/v1/categories?type=INCOME')
        .set('Cookie', cookieB)
        .expect(200);
      expect(income.body.data.categories).toEqual([]);
    });

    it('rejects an invalid type filter', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/categories?type=TRANSFER')
        .set('Cookie', cookieA)
        .expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'type',
            message: 'Type must be one of: INCOME, EXPENSE',
          },
        ]),
      });
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/categories')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });
  });

  describe('GET /categories/:id', () => {
    it('returns an owned category', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        description: 'Food and grocery expenses',
        type: 'EXPENSE',
      }).expect(201);
      const createdCategory = created.body.data.category as { id: string };

      const response = await request(app.getHttpServer())
        .get(`/api/v1/categories/${createdCategory.id}`)
        .set('Cookie', cookieA)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Category retrieved successfully',
        data: { category: createdCategory },
      });
    });

    it('returns 404 for another user category without leaking its existence', async () => {
      const created = await createCategory(cookieB, {
        name: 'Private Category',
        type: 'EXPENSE',
      }).expect(201);
      const otherCategory = created.body.data.category as { id: string };

      const response = await request(app.getHttpServer())
        .get(`/api/v1/categories/${otherCategory.id}`)
        .set('Cookie', cookieA)
        .expect(404);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      expect(response.text).not.toContain('Private Category');
    });

    it('returns 404 for a nonexistent category', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/categories/11111111-1111-4111-8111-111111111111')
        .set('Cookie', cookieA)
        .expect(404);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
    });

    it('rejects an invalid category id with 400', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/categories/not-a-uuid')
        .set('Cookie', cookieA)
        .expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'id', message: 'Category ID must be a valid UUID' }],
      });
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/categories/6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });
  });

  describe('PATCH /categories/:id', () => {
    const missingCategoryId = '11111111-1111-4111-8111-111111111111';

    it('updates name, description and type for an owned category and returns sanitized data', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        description: 'Food and grocery expenses',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const response = await updateCategory(cookieA, id, {
        name: '  Dining  ',
        description: '  Eating out and takeaway  ',
        type: 'INCOME',
      }).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Category updated successfully',
        data: {
          category: {
            id,
            name: 'Dining',
            description: 'Eating out and takeaway',
            type: 'INCOME',
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
          },
        },
      });
      const updatedCategory = response.body.data.category as Record<
        string,
        unknown
      >;
      expect(Object.keys(updatedCategory).sort()).toEqual([
        'createdAt',
        'description',
        'id',
        'name',
        'type',
        'updatedAt',
      ]);
      expect(updatedCategory).not.toHaveProperty('userId');

      const stored = await prisma.category.findUniqueOrThrow({
        where: { id },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        name: 'Dining',
        description: 'Eating out and takeaway',
        type: 'INCOME',
      });
    });

    it('updates only supplied fields and clears a blank description', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        description: 'Food and grocery expenses',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const response = await updateCategory(cookieA, id, {
        description: '   ',
      }).expect(200);

      expect(response.body.data.category).toMatchObject({
        id,
        name: 'Food',
        description: null,
        type: 'EXPENSE',
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id } }),
      ).resolves.toMatchObject({
        userId: userA.id,
        name: 'Food',
        description: null,
        type: 'EXPENSE',
      });
    });

    it('rejects a duplicate name and type for the same user with 409', async () => {
      await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const transport = await createCategory(cookieA, {
        name: 'Transport',
        type: 'EXPENSE',
      }).expect(201);
      const transportId = transport.body.data.category.id as string;

      const response = await updateCategory(cookieA, transportId, {
        name: '  Food  ',
      }).expect(409);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: transportId } }),
      ).resolves.toMatchObject({ name: 'Transport', type: 'EXPENSE' });
    });

    it('allows renaming to a name that exists only with another type', async () => {
      await createCategory(cookieA, {
        name: 'Food',
        type: 'INCOME',
      }).expect(201);
      const transport = await createCategory(cookieA, {
        name: 'Transport',
        type: 'EXPENSE',
      }).expect(201);
      const transportId = transport.body.data.category.id as string;

      const response = await updateCategory(cookieA, transportId, {
        name: 'Food',
      }).expect(200);

      expect(response.body.data.category).toMatchObject({
        name: 'Food',
        type: 'EXPENSE',
      });
      await expect(
        prisma.category.count({
          where: { userId: userA.id, name: 'Food', type: 'EXPENSE' },
        }),
      ).resolves.toBe(1);
    });

    it('allows descriptive updates while transactions exist if the type is unchanged', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;
      const transaction = await seedTransaction(userA.id, id, 'EXPENSE');

      const response = await updateCategory(cookieA, id, {
        name: 'Meals',
        description: 'Dining out',
        type: 'EXPENSE',
      }).expect(200);

      expect(response.body.data.category).toMatchObject({
        id,
        name: 'Meals',
        description: 'Dining out',
        type: 'EXPENSE',
      });
      await expect(
        prisma.transaction.findUniqueOrThrow({
          where: { id: transaction.id },
        }),
      ).resolves.toMatchObject({
        categoryId: id,
        userId: userA.id,
        type: 'EXPENSE',
      });
    });

    it('refuses to change the type while transactions reference the category', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;
      const transaction = await seedTransaction(userA.id, id, 'EXPENSE');

      const response = await updateCategory(cookieA, id, {
        type: 'INCOME',
      }).expect(409);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_TYPE_IN_USE_MESSAGE,
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id } }),
      ).resolves.toMatchObject({ type: 'EXPENSE' });
      await expect(
        prisma.transaction.findUniqueOrThrow({
          where: { id: transaction.id },
        }),
      ).resolves.toMatchObject({
        categoryId: id,
        userId: userA.id,
        type: 'EXPENSE',
      });
    });

    it('rejects an empty update body', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const response = await updateCategory(cookieA, id, {}).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          { field: 'name', message: 'At least one field must be provided' },
        ],
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id } }),
      ).resolves.toMatchObject({ name: 'Food', type: 'EXPENSE' });
    });

    it('rejects invalid values and client-supplied ownership fields', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const invalidType = await updateCategory(cookieA, id, {
        type: 'TRANSFER',
      }).expect(400);
      expect(invalidType.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'type',
            message: 'Type must be one of: INCOME, EXPENSE',
          },
        ]),
      });

      const shortName = await updateCategory(cookieA, id, {
        name: ' A ',
      }).expect(400);
      expect(shortName.body.errors).toEqual(
        expect.arrayContaining([
          {
            field: 'name',
            message: 'Name must be at least 2 characters long',
          },
        ]),
      );

      const injectedOwner = await updateCategory(cookieA, id, {
        name: 'Dining',
        userId: userB.id,
      }).expect(400);
      expect(injectedOwner.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          { field: 'userId', message: 'property userId should not exist' },
        ],
      });

      const stored = await prisma.category.findUniqueOrThrow({
        where: { id },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        name: 'Food',
        type: 'EXPENSE',
      });
    });

    it('rejects an invalid category id with 400', async () => {
      const response = await updateCategory(cookieA, 'not-a-uuid', {
        name: 'Dining',
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'id', message: 'Category ID must be a valid UUID' }],
      });
    });

    it('returns 404 for another user category and leaves it unchanged', async () => {
      const created = await createCategory(cookieB, {
        name: 'Private Category',
        type: 'EXPENSE',
      }).expect(201);
      const otherCategoryId = created.body.data.category.id as string;

      const response = await updateCategory(cookieA, otherCategoryId, {
        name: 'Hijacked',
        type: 'INCOME',
      }).expect(404);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      expect(response.text).not.toContain('Private Category');
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: otherCategoryId } }),
      ).resolves.toMatchObject({
        userId: userB.id,
        name: 'Private Category',
        type: 'EXPENSE',
      });
    });

    it('returns 404 for a nonexistent category', async () => {
      const response = await updateCategory(cookieA, missingCategoryId, {
        name: 'Dining',
      }).expect(404);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/categories/${missingCategoryId}`)
        .set('Origin', allowedOrigin)
        .send({ name: 'Dining' })
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('requires a trusted Origin for state-changing requests', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/categories/${id}`)
        .set('Cookie', cookieA)
        .send({ name: 'Dining' })
        .expect(403);

      expect(response.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id } }),
      ).resolves.toMatchObject({ name: 'Food' });
    });
  });

  describe('DELETE /categories/:id', () => {
    const missingCategoryId = '11111111-1111-4111-8111-111111111111';

    it('deletes an owned category and returns a success envelope', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const response = await deleteCategory(cookieA, id).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Category deleted successfully',
        data: {},
      });
      await expect(
        prisma.category.findUnique({ where: { id } }),
      ).resolves.toBeNull();

      await deleteCategory(cookieA, id).expect(404);
      const afterDelete = await request(app.getHttpServer())
        .get(`/api/v1/categories/${id}`)
        .set('Cookie', cookieA)
        .expect(404);
      expect(afterDelete.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
    });

    it('preserves linked transactions and clears only their categoryId', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;
      const transaction = await seedTransaction(
        userA.id,
        id,
        'EXPENSE',
        'Lunch',
      );

      await deleteCategory(cookieA, id).expect(200);

      const preserved = await prisma.transaction.findUniqueOrThrow({
        where: { id: transaction.id },
      });
      expect(preserved).toMatchObject({
        description: 'Lunch',
        type: 'EXPENSE',
        userId: userA.id,
        categoryId: null,
      });
      expect(Number(preserved.amount)).toBe(25.5);
      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(1);
    });

    it('returns 404 for another user category and preserves it and its transactions', async () => {
      const created = await createCategory(cookieB, {
        name: 'Private Category',
        type: 'EXPENSE',
      }).expect(201);
      const otherCategoryId = created.body.data.category.id as string;
      const transaction = await seedTransaction(
        userB.id,
        otherCategoryId,
        'EXPENSE',
      );

      const response = await deleteCategory(cookieA, otherCategoryId).expect(
        404,
      );

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: otherCategoryId } }),
      ).resolves.toMatchObject({ userId: userB.id });
      await expect(
        prisma.transaction.findUniqueOrThrow({
          where: { id: transaction.id },
        }),
      ).resolves.toMatchObject({ categoryId: otherCategoryId });
    });

    it('rejects an invalid category id with 400', async () => {
      const response = await deleteCategory(cookieA, 'not-a-uuid').expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'id', message: 'Category ID must be a valid UUID' }],
      });
    });

    it('returns 404 for a nonexistent category', async () => {
      const response = await deleteCategory(cookieA, missingCategoryId).expect(
        404,
      );

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .delete(`/api/v1/categories/${missingCategoryId}`)
        .set('Origin', allowedOrigin)
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('requires a trusted Origin for state-changing requests', async () => {
      const created = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(201);
      const id = created.body.data.category.id as string;

      const response = await request(app.getHttpServer())
        .delete(`/api/v1/categories/${id}`)
        .set('Cookie', cookieA)
        .expect(403);

      expect(response.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });
      await expect(
        prisma.category.findUnique({ where: { id } }),
      ).resolves.not.toBeNull();
    });
  });
});
