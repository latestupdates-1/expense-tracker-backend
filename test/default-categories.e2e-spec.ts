import { INestApplication, Logger } from '@nestjs/common';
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
} from './../src/categories/categories.service.js';
import { DEFAULT_CATEGORIES } from './../src/categories/default-categories.js';
import { DefaultCategoriesService } from './../src/categories/default-categories.service.js';
import { configureApp } from './../src/config/app.config.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const TEST_EMAIL_DOMAIN = '@default-categories-e2e.example';
const TEST_PASSWORD = 'SecurePassword123!';
const EXPECTED_DEFAULTS = DEFAULT_CATEGORIES.map(
  ({ name, type }) => `${type}:${name}`,
).sort();
const EXPECTED_INCOME_NAMES = DEFAULT_CATEGORIES.filter(
  ({ type }) => type === 'INCOME',
).map(({ name }) => name);
const EXPECTED_EXPENSE_NAMES = DEFAULT_CATEGORIES.filter(
  ({ type }) => type === 'EXPENSE',
).map(({ name }) => name);

function accessTokenFrom(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const cookies = header ? (Array.isArray(header) ? header : [header]) : [];
  const cookie = cookies.find((value) => value.startsWith('access_token='));
  if (!cookie) {
    throw new Error('access_token cookie not found');
  }
  return decodeURIComponent(cookie.split(';')[0].slice('access_token='.length));
}

describe('Default categories (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let defaultCategoriesService: DefaultCategoriesService;
  let allowedOrigin: string;

  const registerUser = (name: string, email: string) =>
    request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name, email, password: TEST_PASSWORD });

  const loginCookie = async (email: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    return `access_token=${accessTokenFrom(response)}`;
  };

  const listCategories = (cookie: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/v1/categories${query}`)
      .set('Cookie', cookie);

  const createCategory = (cookie: string, payload: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload);

  const updateCategory = (
    cookie: string,
    id: string,
    payload: Record<string, unknown>,
  ) =>
    request(app.getHttpServer())
      .patch(`/api/v1/categories/${id}`)
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload);

  const deleteCategory = (cookie: string, id: string) =>
    request(app.getHttpServer())
      .delete(`/api/v1/categories/${id}`)
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin);

  const createLegacyUser = async (name: string, email: string) => {
    const passwordHash = await hash(TEST_PASSWORD, PASSWORD_HASH_OPTIONS);
    return prisma.user.create({
      data: { name, email, password: passwordHash },
      select: { id: true, name: true, email: true },
    });
  };

  const deleteTestData = async (): Promise<void> => {
    const testUsers = { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } };
    // Transactions are deleted first: deleting a category only nulls their
    // categoryId, so they would otherwise survive the category cleanup.
    await prisma.transaction.deleteMany({ where: testUsers });
    await prisma.category.deleteMany({ where: testUsers });
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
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
    defaultCategoriesService = app.get(DefaultCategoriesService);
    allowedOrigin = configService
      .getOrThrow<string>('FRONTEND_URL')
      .split(',')[0]
      .trim();

    await deleteTestData();
  });

  beforeEach(async () => {
    await deleteTestData();
  });

  afterAll(async () => {
    await deleteTestData();
    vi.unstubAllEnvs();
    await app.close();
  });

  describe('registration defaults', () => {
    it('creates all default categories owned by the newly registered user', async () => {
      const email = `new-user${TEST_EMAIL_DOMAIN}`;
      const registration = await registerUser('New User', email).expect(201);
      const userId = registration.body.data.user.id as string;

      const stored = await prisma.category.findMany({
        where: { userId },
        select: { name: true, type: true, description: true },
      });
      expect(stored).toHaveLength(14);
      expect(stored.map(({ name, type }) => `${type}:${name}`).sort()).toEqual(
        EXPECTED_DEFAULTS,
      );
      expect(stored.every(({ description }) => description === null)).toBe(
        true,
      );

      const cookie = await loginCookie(email);
      const list = await listCategories(cookie).expect(200);
      expect(list.body.message).toBe('Categories retrieved successfully');
      const categories = list.body.data.categories as Array<
        Record<string, unknown>
      >;
      expect(categories).toHaveLength(14);
      expect(
        categories
          .map(({ name, type }) => `${String(type)}:${String(name)}`)
          .sort(),
      ).toEqual(EXPECTED_DEFAULTS);
      for (const category of categories) {
        expect(category).not.toHaveProperty('userId');
      }

      const income = await listCategories(cookie, '?type=INCOME').expect(200);
      expect(
        (income.body.data.categories as Array<{ name: string }>)
          .map(({ name }) => name)
          .sort(),
      ).toEqual([...EXPECTED_INCOME_NAMES].sort());

      const expense = await listCategories(cookie, '?type=EXPENSE').expect(200);
      expect(
        (expense.body.data.categories as Array<{ name: string }>)
          .map(({ name }) => name)
          .sort(),
      ).toEqual([...EXPECTED_EXPENSE_NAMES].sort());

      const summary = await defaultCategoriesService.seedExistingUsers({
        userId,
      });
      expect(summary).toEqual({ usersProcessed: 1, categoriesCreated: 0 });
      await expect(prisma.category.count({ where: { userId } })).resolves.toBe(
        14,
      );
    });

    it('rolls back account creation when default category creation fails', async () => {
      const email = `rollback${TEST_EMAIL_DOMAIN}`;
      const errorSpy = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const seedSpy = vi
        .spyOn(defaultCategoriesService, 'createDefaultsForUser')
        .mockRejectedValueOnce(new Error('forced default seeding failure'));

      try {
        const response = await registerUser('Rollback User', email).expect(500);

        expect(response.body).toEqual({
          success: false,
          message: 'Internal server error',
        });
        expect(response.text).not.toContain('forced default seeding failure');
        expect(response.text).not.toContain('stack');
        await expect(prisma.user.count({ where: { email } })).resolves.toBe(0);
        await expect(
          prisma.category.count({
            where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
          }),
        ).resolves.toBe(0);
      } finally {
        seedSpy.mockRestore();
        errorSpy.mockRestore();
      }
    });
  });

  describe('per-user isolation', () => {
    it('lets two users independently create identical category names without sharing data', async () => {
      const emailA = `alice${TEST_EMAIL_DOMAIN}`;
      const emailB = `bob${TEST_EMAIL_DOMAIN}`;
      const registrationA = await registerUser('Alice', emailA).expect(201);
      const registrationB = await registerUser('Bob', emailB).expect(201);
      const userAId = registrationA.body.data.user.id as string;
      const userBId = registrationB.body.data.user.id as string;
      expect(userAId).not.toBe(userBId);

      const cookieA = await loginCookie(emailA);
      const cookieB = await loginCookie(emailB);

      const createdA = await createCategory(cookieA, {
        name: 'Side Hustle',
        description: 'Alice freelance work',
        type: 'INCOME',
      }).expect(201);
      const createdB = await createCategory(cookieB, {
        name: 'Side Hustle',
        description: 'Bob freelance work',
        type: 'INCOME',
      }).expect(201);
      const categoryAId = createdA.body.data.category.id as string;
      const categoryBId = createdB.body.data.category.id as string;
      expect(categoryAId).not.toBe(categoryBId);

      const listA = await listCategories(cookieA).expect(200);
      const listB = await listCategories(cookieB).expect(200);
      const categoriesA = listA.body.data.categories as Array<{
        id: string;
        name: string;
        type: string;
        description: string | null;
      }>;
      const categoriesB = listB.body.data.categories as Array<{
        id: string;
        name: string;
        type: string;
        description: string | null;
      }>;
      expect(categoriesA).toHaveLength(15);
      expect(categoriesB).toHaveLength(15);
      expect(categoriesA.find(({ id }) => id === categoryAId)).toMatchObject({
        name: 'Side Hustle',
        type: 'INCOME',
        description: 'Alice freelance work',
      });
      expect(categoriesA.find(({ id }) => id === categoryBId)).toBeUndefined();
      expect(categoriesB.find(({ id }) => id === categoryBId)).toMatchObject({
        name: 'Side Hustle',
        type: 'INCOME',
        description: 'Bob freelance work',
      });
      expect(categoriesB.find(({ id }) => id === categoryAId)).toBeUndefined();
      const idsA = new Set(categoriesA.map(({ id }) => id));
      expect(categoriesB.some(({ id }) => idsA.has(id))).toBe(false);

      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: categoryAId } }),
      ).resolves.toMatchObject({ userId: userAId, name: 'Side Hustle' });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: categoryBId } }),
      ).resolves.toMatchObject({ userId: userBId, name: 'Side Hustle' });

      const crossGet = await request(app.getHttpServer())
        .get(`/api/v1/categories/${categoryBId}`)
        .set('Cookie', cookieA)
        .expect(404);
      expect(crossGet.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });

      const crossPatch = await updateCategory(cookieA, categoryBId, {
        name: 'Hijacked',
        description: 'Stolen',
      }).expect(404);
      expect(crossPatch.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });

      const crossDelete = await deleteCategory(cookieA, categoryBId).expect(
        404,
      );
      expect(crossDelete.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: categoryBId } }),
      ).resolves.toMatchObject({
        userId: userBId,
        name: 'Side Hustle',
        description: 'Bob freelance work',
      });

      const duplicateDefault = await createCategory(cookieA, {
        name: 'Food',
        type: 'EXPENSE',
      }).expect(409);
      expect(duplicateDefault.body).toEqual({
        success: false,
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
      });

      const sameNameOtherType = await createCategory(cookieA, {
        name: 'Food',
        type: 'INCOME',
      }).expect(201);
      expect(sameNameOtherType.body.data.category).toMatchObject({
        name: 'Food',
        type: 'INCOME',
      });
    });
  });

  describe('seedExistingUsers', () => {
    it('backfills missing defaults idempotently without touching existing data', async () => {
      const legacyUser = await createLegacyUser(
        'Legacy User',
        `legacy${TEST_EMAIL_DOMAIN}`,
      );
      const untouchedUser = await createLegacyUser(
        'Untouched User',
        `untouched${TEST_EMAIL_DOMAIN}`,
      );

      const customCategory = await prisma.category.create({
        data: {
          userId: legacyUser.id,
          name: 'Custom Hobby',
          description: 'User-created category',
          type: 'EXPENSE',
        },
      });
      // Same name and type as a default, but customized: seeding must keep it.
      const existingFood = await prisma.category.create({
        data: {
          userId: legacyUser.id,
          name: 'Food',
          description: 'My custom food description',
          type: 'EXPENSE',
        },
      });
      const transaction = await prisma.transaction.create({
        data: {
          description: 'Linked lunch',
          amount: '12.34',
          type: 'EXPENSE',
          transactionDate: new Date('2026-12-01'),
          userId: legacyUser.id,
          categoryId: existingFood.id,
        },
      });
      const userBefore = await prisma.user.findUniqueOrThrow({
        where: { id: legacyUser.id },
      });

      const firstRun = await defaultCategoriesService.seedExistingUsers({
        userId: legacyUser.id,
      });
      expect(firstRun).toEqual({ usersProcessed: 1, categoriesCreated: 13 });

      const categoriesAfterFirstRun = await prisma.category.findMany({
        where: { userId: legacyUser.id },
      });
      expect(categoriesAfterFirstRun).toHaveLength(15);
      expect(
        categoriesAfterFirstRun
          .map(({ name, type }) => `${type}:${name}`)
          .sort(),
      ).toEqual([...EXPECTED_DEFAULTS, 'EXPENSE:Custom Hobby'].sort());
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: existingFood.id } }),
      ).resolves.toMatchObject({
        userId: legacyUser.id,
        name: 'Food',
        type: 'EXPENSE',
        description: 'My custom food description',
      });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: customCategory.id } }),
      ).resolves.toMatchObject({
        name: 'Custom Hobby',
        description: 'User-created category',
      });
      await expect(
        prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } }),
      ).resolves.toEqual(transaction);
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: legacyUser.id } }),
      ).resolves.toEqual(userBefore);

      const secondRun = await defaultCategoriesService.seedExistingUsers({
        userId: legacyUser.id,
      });
      expect(secondRun).toEqual({ usersProcessed: 1, categoriesCreated: 0 });
      await expect(
        prisma.category.count({ where: { userId: legacyUser.id } }),
      ).resolves.toBe(15);
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: existingFood.id } }),
      ).resolves.toMatchObject({
        description: 'My custom food description',
      });
      await expect(
        prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } }),
      ).resolves.toEqual(transaction);

      // Other users are not processed when a target user is specified.
      await expect(
        prisma.category.count({ where: { userId: untouchedUser.id } }),
      ).resolves.toBe(0);
    });

    it('does not overwrite a default category customized after registration', async () => {
      const email = `customized${TEST_EMAIL_DOMAIN}`;
      const registration = await registerUser('Customizer', email).expect(201);
      const userId = registration.body.data.user.id as string;
      const cookie = await loginCookie(email);
      const list = await listCategories(cookie).expect(200);
      const food = (
        list.body.data.categories as Array<{
          id: string;
          name: string;
          type: string;
        }>
      ).find(({ name, type }) => name === 'Food' && type === 'EXPENSE');
      if (!food) {
        throw new Error('default Food category not found');
      }

      await updateCategory(cookie, food.id, {
        name: 'Eating Out',
        description: 'Customized default',
      }).expect(200);

      // Renaming frees the (userId, name, type) key of the original default,
      // so backfilling restores the missing "Food" default without modifying
      // the renamed category.
      const summary = await defaultCategoriesService.seedExistingUsers({
        userId,
      });
      expect(summary).toEqual({ usersProcessed: 1, categoriesCreated: 1 });
      await expect(
        prisma.category.findUniqueOrThrow({ where: { id: food.id } }),
      ).resolves.toMatchObject({
        name: 'Eating Out',
        description: 'Customized default',
        type: 'EXPENSE',
      });
      await expect(prisma.category.count({ where: { userId } })).resolves.toBe(
        15,
      );

      const repeat = await defaultCategoriesService.seedExistingUsers({
        userId,
      });
      expect(repeat).toEqual({ usersProcessed: 1, categoriesCreated: 0 });
      await expect(prisma.category.count({ where: { userId } })).resolves.toBe(
        15,
      );
    });

    it('returns a zeroed summary for an unknown user', async () => {
      const summary = await defaultCategoriesService.seedExistingUsers({
        userId: '11111111-1111-4111-8111-111111111111',
      });
      expect(summary).toEqual({ usersProcessed: 0, categoriesCreated: 0 });
    });
  });
});
