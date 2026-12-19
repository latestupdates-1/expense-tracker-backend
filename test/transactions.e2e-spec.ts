import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PASSWORD_HASH_OPTIONS } from './../src/auth/auth.service.js';
import { CATEGORY_NOT_FOUND_MESSAGE } from './../src/categories/categories.service.js';
import { configureApp } from './../src/config/app.config.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { CATEGORY_TYPE_MISMATCH_MESSAGE, TransactionsService } from './../src/transactions/transactions.service.js';

const TEST_EMAIL_DOMAIN = '@transactions-e2e.example';
const TEST_PASSWORD = 'SecurePassword123!';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missingCategoryId = '11111111-1111-4111-8111-111111111111';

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

describe('Transactions (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let allowedOrigin: string;
  let userA: { id: string; name: string; email: string };
  let userB: { id: string; name: string; email: string };
  let expenseCategoryA: { id: string; name: string; type: 'EXPENSE' };
  let incomeCategoryA: { id: string; name: string; type: 'INCOME' };
  let expenseCategoryB: { id: string; name: string; type: 'EXPENSE' };
  let cookieA: string;

  const loginCookie = async (email: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    return `access_token=${accessTokenFrom(response)}`;
  };

  const createTransaction = (
    cookie: string,
    payload: Record<string, unknown>,
  ) => {
    return request(app.getHttpServer())
      .post('/api/v1/transactions')
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload);
  };

  const createBulk = (cookie: string, payload: unknown) =>
    request(app.getHttpServer())
      .post('/api/v1/transactions/bulk')
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload as object);

  const basePayload = (): Record<string, unknown> => ({
    description: 'Lunch with the team',
    amount: 25.5,
    type: 'EXPENSE',
    transactionDate: '2026-12-17',
    categoryId: expenseCategoryA.id,
  });

  const getTransactions = (cookie: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/v1/transactions${query}`)
      .set('Cookie', cookie);

  const getTransaction = (cookie: string, id: string) =>
    request(app.getHttpServer())
      .get(`/api/v1/transactions/${id}`)
      .set('Cookie', cookie);

  const updateTransaction = (
    cookie: string,
    id: string,
    payload: Record<string, unknown>,
  ) =>
    request(app.getHttpServer())
      .patch(`/api/v1/transactions/${id}`)
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin)
      .send(payload);

  const deleteTransaction = (cookie: string, id: string) =>
    request(app.getHttpServer())
      .delete(`/api/v1/transactions/${id}`)
      .set('Cookie', cookie)
      .set('Origin', allowedOrigin);

  interface SeedTransactionInput {
    userId?: string;
    description: string;
    amount: string;
    type: 'INCOME' | 'EXPENSE';
    transactionDate: string;
    categoryId?: string | null;
    createdAt?: Date;
  }

  const seedTransaction = async (input: SeedTransactionInput) => {
    const record = await prisma.transaction.create({
      data: {
        userId: input.userId ?? userA.id,
        description: input.description,
        amount: input.amount,
        type: input.type,
        transactionDate: new Date(`${input.transactionDate}T00:00:00.000Z`),
        categoryId: input.categoryId ?? null,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      },
      select: {
        id: true,
        description: true,
        amount: true,
        type: true,
        transactionDate: true,
        categoryId: true,
        createdAt: true,
      },
    });
    return { ...record, amount: record.amount.toFixed(2) };
  };

  const seedStandardTransactions = async () => {
    const lunchExpense = await seedTransaction({
      description: 'Lunch with the team',
      amount: '25.50',
      type: 'EXPENSE',
      transactionDate: '2026-12-05',
      categoryId: expenseCategoryA.id,
    });
    const teamLunch = await seedTransaction({
      description: 'Team lunch coffee',
      amount: '12.00',
      type: 'EXPENSE',
      transactionDate: '2026-12-10',
      categoryId: null,
    });
    const salary = await seedTransaction({
      description: 'Monthly salary',
      amount: '2500.00',
      type: 'INCOME',
      transactionDate: '2026-12-15',
      categoryId: incomeCategoryA.id,
    });
    const lunchMeeting = await seedTransaction({
      description: 'Lunch meeting',
      amount: '40.00',
      type: 'EXPENSE',
      transactionDate: '2026-12-20',
      categoryId: expenseCategoryA.id,
    });
    const oldLunch = await seedTransaction({
      description: 'Lunch previous month',
      amount: '15.00',
      type: 'EXPENSE',
      transactionDate: '2026-11-30',
      categoryId: expenseCategoryA.id,
    });
    return { lunchExpense, teamLunch, salary, lunchMeeting, oldLunch };
  };

  const deleteTestTransactions = async (): Promise<void> => {
    await prisma.transaction.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
  };

  const deleteTestData = async (): Promise<void> => {
    const testUsers = { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } };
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
    allowedOrigin = configService
      .getOrThrow<string>('FRONTEND_URL')
      .split(',')[0]
      .trim();

    await deleteTestData();

    const passwordHash = await hash(TEST_PASSWORD, PASSWORD_HASH_OPTIONS);
    userA = await prisma.user.create({
      data: {
        name: 'Transaction Owner',
        email: userAEmail,
        password: passwordHash,
      },
      select: { id: true, name: true, email: true },
    });
    userB = await prisma.user.create({
      data: { name: 'Other User', email: userBEmail, password: passwordHash },
      select: { id: true, name: true, email: true },
    });

    expenseCategoryA = (await prisma.category.create({
      data: { userId: userA.id, name: 'Food', type: 'EXPENSE' },
      select: { id: true, name: true, type: true },
    })) as { id: string; name: string; type: 'EXPENSE' };
    incomeCategoryA = (await prisma.category.create({
      data: { userId: userA.id, name: 'Salary', type: 'INCOME' },
      select: { id: true, name: true, type: true },
    })) as { id: string; name: string; type: 'INCOME' };
    expenseCategoryB = (await prisma.category.create({
      data: { userId: userB.id, name: 'Food', type: 'EXPENSE' },
      select: { id: true, name: true, type: true },
    })) as { id: string; name: string; type: 'EXPENSE' };

    cookieA = await loginCookie(userAEmail);
  });

  beforeEach(async () => {
    await deleteTestTransactions();
  });

  afterAll(async () => {
    await deleteTestData();
    vi.unstubAllEnvs();
    await app.close();
  });

  describe('POST /transactions', () => {
    it('creates an income transaction with matching category information', async () => {
      const response = await createTransaction(cookieA, {
        description: '  Monthly salary  ',
        amount: 2500,
        type: 'INCOME',
        transactionDate: '2026-12-01',
        categoryId: incomeCategoryA.id,
      }).expect(201);

      expect(response.body).toEqual({
        success: true,
        message: 'Transaction created successfully',
        data: {
          transaction: {
            id: expect.stringMatching(UUID_PATTERN),
            description: 'Monthly salary',
            amount: '2500.00',
            type: 'INCOME',
            transactionDate: '2026-12-01',
            categoryId: incomeCategoryA.id,
            category: {
              id: incomeCategoryA.id,
              name: 'Salary',
              type: 'INCOME',
            },
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
          },
        },
      });

      const transaction = response.body.data.transaction as Record<
        string,
        unknown
      >;
      expect(Object.keys(transaction).sort()).toEqual([
        'amount',
        'category',
        'categoryId',
        'createdAt',
        'description',
        'id',
        'transactionDate',
        'type',
        'updatedAt',
      ]);
      expect(transaction).not.toHaveProperty('userId');
      expect(typeof transaction.amount).toBe('string');

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: transaction.id as string },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        description: 'Monthly salary',
        type: 'INCOME',
        categoryId: incomeCategoryA.id,
      });
      expect(stored.amount.toFixed(2)).toBe('2500.00');
      expect(stored.transactionDate.toISOString().slice(0, 10)).toBe(
        '2026-12-01',
      );
    });

    it('creates an expense transaction with matching category information', async () => {
      const response = await createTransaction(cookieA, basePayload()).expect(
        201,
      );

      expect(response.body.data.transaction).toMatchObject({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
        category: {
          id: expenseCategoryA.id,
          name: 'Food',
          type: 'EXPENSE',
        },
      });
      expect(response.body.data.transaction).not.toHaveProperty('userId');

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: response.body.data.transaction.id as string },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        categoryId: expenseCategoryA.id,
        type: 'EXPENSE',
      });
      expect(stored.amount.toFixed(2)).toBe('25.50');
    });

    it('creates an uncategorized transaction when categoryId is omitted', async () => {
      const { categoryId: _categoryId, ...payload } = basePayload();

      const response = await createTransaction(cookieA, payload).expect(201);

      expect(response.body.data.transaction).toMatchObject({
        categoryId: null,
        category: null,
        type: 'EXPENSE',
        amount: '25.50',
      });

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: response.body.data.transaction.id as string },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        categoryId: null,
      });
    });

    it('creates an uncategorized transaction when categoryId is null', async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
        categoryId: null,
      }).expect(201);

      expect(response.body.data.transaction).toMatchObject({
        categoryId: null,
        category: null,
      });
      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: response.body.data.transaction.id as string },
      });
      expect(stored.categoryId).toBeNull();
    });

    it('accepts the maximum DECIMAL(12, 2) amount and serializes it as a string', async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
        amount: 9999999999.99,
        categoryId: incomeCategoryA.id,
        type: 'INCOME',
      }).expect(201);

      expect(response.body.data.transaction.amount).toBe('9999999999.99');
      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: response.body.data.transaction.id as string },
      });
      expect(stored.amount.toFixed(2)).toBe('9999999999.99');
    });

    it('accepts the minimum amount of 0.01 and serializes it as a string', async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
        amount: 0.01,
        categoryId: null,
      }).expect(201);

      expect(response.body.data.transaction.amount).toBe('0.01');
      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: response.body.data.transaction.id as string },
      });
      expect(stored.amount.toFixed(2)).toBe('0.01');
    });

    it('rejects invalid amounts with 400 and creates nothing', async () => {
      const cases: Array<[unknown, string]> = [
        [0, 'Amount must be greater than 0'],
        [-10, 'Amount must be greater than 0'],
        [1e-7, 'Amount must be a number with at most 2 decimal places'],
        [2e-7, 'Amount must be a number with at most 2 decimal places'],
        [1e-8, 'Amount must be a number with at most 2 decimal places'],
        [12.345, 'Amount must be a number with at most 2 decimal places'],
        ['25.50', 'Amount must be a number with at most 2 decimal places'],
        [10000000000, 'Amount must not exceed 9999999999.99'],
      ];

      for (const [amount, message] of cases) {
        const response = await createTransaction(cookieA, {
          ...basePayload(),
          amount,
        }).expect(400);

        expect(response.body).toEqual({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([{ field: 'amount', message }]),
        });
      }

      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('rejects an invalid transaction type', async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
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
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('rejects invalid transaction dates', async () => {
      const impossibleDate = await createTransaction(cookieA, {
        ...basePayload(),
        transactionDate: '2026-02-30',
      }).expect(400);
      expect(impossibleDate.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'transactionDate',
            message: 'Transaction date must be a valid calendar date',
          },
        ]),
      });

      const malformedDate = await createTransaction(cookieA, {
        ...basePayload(),
        transactionDate: '17-12-2026',
      }).expect(400);
      expect(malformedDate.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'transactionDate',
            message: 'Transaction date must use the YYYY-MM-DD format',
          },
        ]),
      });

      for (const transactionDate of [
        '2026-02-29',
        '0000-01-01',
        '0001-01-01',
      ]) {
        const invalidCalendarDate = await createTransaction(cookieA, {
          ...basePayload(),
          transactionDate,
        }).expect(400);
        expect(invalidCalendarDate.body).toEqual({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([
            {
              field: 'transactionDate',
              message: 'Transaction date must be a valid calendar date',
            },
          ]),
        });
      }

      const datetime = await createTransaction(cookieA, {
        ...basePayload(),
        transactionDate: '2026-12-17T00:00:00.000Z',
      }).expect(400);
      expect(datetime.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'transactionDate',
            message: 'Transaction date must use the YYYY-MM-DD format',
          },
        ]),
      });

      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('rejects empty or oversized descriptions and client-supplied ownership fields', async () => {
      const emptyDescription = await createTransaction(cookieA, {
        ...basePayload(),
        description: '   ',
      }).expect(400);
      expect(emptyDescription.body.errors).toContainEqual({
        field: 'description',
        message: 'Description must not be empty',
      });

      const longDescription = await createTransaction(cookieA, {
        ...basePayload(),
        description: 'a'.repeat(256),
      }).expect(400);
      expect(longDescription.body.errors).toContainEqual({
        field: 'description',
        message: 'Description must not exceed 255 characters',
      });

      const injectedOwner = await createTransaction(cookieA, {
        ...basePayload(),
        userId: userB.id,
      }).expect(400);
      expect(injectedOwner.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          { field: 'userId', message: 'property userId should not exist' },
        ],
      });

      await expect(
        prisma.transaction.count({
          where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
        }),
      ).resolves.toBe(0);
    });

    it('returns 404 for a nonexistent category', async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
        categoryId: missingCategoryId,
      }).expect(404);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it("returns 404 for another user's category without leaking its data", async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
        categoryId: expenseCategoryB.id,
      }).expect(404);

      expect(response.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      expect(response.text).not.toContain('Food');
      await expect(
        prisma.transaction.count({
          where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
        }),
      ).resolves.toBe(0);
    });

    it('rejects a category whose type does not match the transaction type', async () => {
      const expenseWithIncomeCategory = await createTransaction(cookieA, {
        ...basePayload(),
        categoryId: incomeCategoryA.id,
      }).expect(400);
      expect(expenseWithIncomeCategory.body).toEqual({
        success: false,
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      });

      const incomeWithExpenseCategory = await createTransaction(cookieA, {
        ...basePayload(),
        type: 'INCOME',
        categoryId: expenseCategoryA.id,
      }).expect(400);
      expect(incomeWithExpenseCategory.body).toEqual({
        success: false,
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      });

      await expect(
        prisma.transaction.count({
          where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
        }),
      ).resolves.toBe(0);
    });

    it('rejects an invalid categoryId with 400', async () => {
      const response = await createTransaction(cookieA, {
        ...basePayload(),
        categoryId: 'not-a-uuid',
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'categoryId',
            message: 'Category ID must be a valid UUID',
          },
        ],
      });
      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/transactions')
        .set('Origin', allowedOrigin)
        .send(basePayload())
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });

    it('requires a trusted Origin for state-changing requests', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/transactions')
        .set('Cookie', cookieA)
        .send(basePayload())
        .expect(403);

      expect(response.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });
      await expect(
        prisma.transaction.count({ where: { userId: userA.id } }),
      ).resolves.toBe(0);
    });
  });

  describe('POST /transactions/bulk', () => {
    const bulkRow = (overrides: Record<string, unknown> = {}) => ({
      description: 'Bulk lunch',
      amount: 12.5,
      type: 'EXPENSE',
      transactionDate: '2026-12-17',
      categoryId: expenseCategoryA.id,
      ...overrides,
    });

    const countUserATransactions = () =>
      prisma.transaction.count({ where: { userId: userA.id } });

    it('creates a single transaction and returns the single-create shape', async () => {
      const response = await createBulk(cookieA, {
        transactions: [
          {
            description: '  Coffee  ',
            amount: 0.1,
            type: 'EXPENSE',
            transactionDate: '2026-12-17',
          },
        ],
      }).expect(201);

      expect(response.body).toEqual({
        success: true,
        message: '1 transaction created',
        data: {
          count: 1,
          transactions: [
            {
              id: expect.stringMatching(UUID_PATTERN),
              description: 'Coffee',
              amount: '0.10',
              type: 'EXPENSE',
              transactionDate: '2026-12-17',
              categoryId: null,
              category: null,
              createdAt: expect.any(String),
              updatedAt: expect.any(String),
            },
          ],
        },
      });

      const created = response.body.data.transactions[0] as Record<
        string,
        unknown
      >;
      expect(Object.keys(created).sort()).toEqual([
        'amount',
        'category',
        'categoryId',
        'createdAt',
        'description',
        'id',
        'transactionDate',
        'type',
        'updatedAt',
      ]);
      expect(created).not.toHaveProperty('userId');

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: created.id as string },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        categoryId: null,
        description: 'Coffee',
      });
      expect(stored.amount.toFixed(2)).toBe('0.10');
    });

    it('creates several rows in submitted order and updates dashboard totals', async () => {
      const response = await createBulk(cookieA, {
        transactions: [
          bulkRow({ description: 'First expense', amount: 0.1 }),
          bulkRow({
            description: 'Second expense',
            amount: 0.2,
            categoryId: null,
          }),
          bulkRow({
            description: 'Large income',
            amount: 9999999999.99,
            type: 'INCOME',
            categoryId: incomeCategoryA.id,
          }),
        ],
      }).expect(201);

      expect(response.body.message).toBe('3 transactions created');
      expect(response.body.data.count).toBe(3);

      const created = response.body.data.transactions as Array<{
        description: string;
        amount: string;
        categoryId: string | null;
        category: Record<string, unknown> | null;
      }>;
      expect(
        created.map(({ description, amount }) => ({ description, amount })),
      ).toEqual([
        { description: 'First expense', amount: '0.10' },
        { description: 'Second expense', amount: '0.20' },
        { description: 'Large income', amount: '9999999999.99' },
      ]);
      expect(created[0].category).toEqual({
        id: expenseCategoryA.id,
        name: 'Food',
        type: 'EXPENSE',
      });
      expect(created[1].categoryId).toBeNull();
      expect(created[1].category).toBeNull();
      expect(created[2].category).toEqual({
        id: incomeCategoryA.id,
        name: 'Salary',
        type: 'INCOME',
      });

      const storedRows = await prisma.transaction.findMany({
        where: { userId: userA.id },
      });
      expect(storedRows).toHaveLength(3);
      expect(storedRows.every((row) => row.userId === userA.id)).toBe(true);
      const amountsByDescription = new Map(
        storedRows.map((row) => [row.description, row.amount.toFixed(2)]),
      );
      expect(amountsByDescription.get('First expense')).toBe('0.10');
      expect(amountsByDescription.get('Second expense')).toBe('0.20');
      expect(amountsByDescription.get('Large income')).toBe('9999999999.99');

      const summary = await request(app.getHttpServer())
        .get('/api/v1/dashboard/summary')
        .set('Cookie', cookieA)
        .expect(200);
      expect(summary.body.data).toMatchObject({
        totalIncome: '9999999999.99',
        totalExpenses: '0.30',
        balance: '9999999999.69',
      });
    });

    it('accepts exactly the maximum of 50 rows', async () => {
      const transactions = Array.from({ length: 50 }, (_, index) =>
        bulkRow({
          description: `Bulk row ${index}`,
          amount: 1,
          categoryId: null,
        }),
      );

      const response = await createBulk(cookieA, { transactions }).expect(
        201,
      );

      expect(response.body.data.count).toBe(50);
      expect(response.body.data.transactions).toHaveLength(50);
      expect(response.body.data.transactions[0].description).toBe('Bulk row 0');
      expect(response.body.data.transactions[49].description).toBe(
        'Bulk row 49',
      );
      expect(await countUserATransactions()).toBe(50);
    });

    it('collects every row error with its zero-based index and saves nothing', async () => {
      const response = await createBulk(cookieA, {
        transactions: [
          bulkRow(),
          bulkRow({ amount: 0 }),
          bulkRow({ categoryId: incomeCategoryA.id }),
          bulkRow({ description: '' }),
          bulkRow({ transactionDate: '2026-02-30' }),
          bulkRow({ type: 'TRANSFER' }),
          bulkRow({ categoryId: missingCategoryId }),
          { ...bulkRow(), userId: userB.id },
          bulkRow({ categoryId: expenseCategoryB.id }),
        ],
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Some transactions are invalid',
        code: 'BULK_VALIDATION_FAILED',
        errors: expect.arrayContaining([
          {
            index: 1,
            field: 'amount',
            message: 'Amount must be greater than 0',
          },
          {
            index: 2,
            field: 'categoryId',
            message: CATEGORY_TYPE_MISMATCH_MESSAGE,
          },
          {
            index: 3,
            field: 'description',
            message: 'Description must not be empty',
          },
          {
            index: 4,
            field: 'transactionDate',
            message: 'Transaction date must be a valid calendar date',
          },
          {
            index: 5,
            field: 'type',
            message: 'Type must be one of: INCOME, EXPENSE',
          },
          {
            index: 6,
            field: 'categoryId',
            message: CATEGORY_NOT_FOUND_MESSAGE,
          },
          {
            index: 7,
            field: 'userId',
            message: 'property userId should not exist',
          },
          {
            index: 8,
            field: 'categoryId',
            message: CATEGORY_NOT_FOUND_MESSAGE,
          },
        ]),
      });

      const errors = response.body.errors as Array<{ index: number }>;
      expect(errors.some((error) => error.index === 0)).toBe(false);
      expect(await countUserATransactions()).toBe(0);
    });

    it('caps listed row errors at 100', async () => {
      const transactions = Array.from({ length: 50 }, () => ({}));
      const response = await createBulk(cookieA, { transactions }).expect(
        400,
      );

      expect(response.body.code).toBe('BULK_VALIDATION_FAILED');
      expect(response.body.errors).toHaveLength(100);
      expect(await countUserATransactions()).toBe(0);
    });

    it('rejects an empty transactions array with BULK_EMPTY', async () => {
      const response = await createBulk(cookieA, {
        transactions: [],
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Add at least one transaction.',
        code: 'BULK_EMPTY',
      });
      expect(await countUserATransactions()).toBe(0);
    });

    it('rejects more than the maximum with BULK_LIMIT_EXCEEDED', async () => {
      const transactions = Array.from({ length: 51 }, () => bulkRow());
      const response = await createBulk(cookieA, { transactions }).expect(
        400,
      );

      expect(response.body).toEqual({
        success: false,
        message: 'You can add up to 50 transactions at a time.',
        code: 'BULK_LIMIT_EXCEEDED',
      });
      expect(await countUserATransactions()).toBe(0);
    });

    it('rejects a non-array transactions value', async () => {
      const response = await createBulk(cookieA, {
        transactions: 'not-an-array',
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'transactions',
            message: 'Transactions must be an array',
          },
        ],
      });
      expect(await countUserATransactions()).toBe(0);
    });

    it('rejects unknown top-level properties', async () => {
      const response = await createBulk(cookieA, {
        transactions: [bulkRow()],
        userId: userB.id,
      }).expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          { field: 'userId', message: 'property userId should not exist' },
        ],
      });
      expect(await countUserATransactions()).toBe(0);
    });

    it('rolls back every row when insertion fails mid-batch', async () => {
      const service = app.get(TransactionsService);
      const serviceInternals = service as unknown as {
        prisma: PrismaService;
      };
      const originalPrisma = serviceInternals.prisma;
      let createCalls = 0;
      const failingPrisma = originalPrisma.$extends({
        query: {
          transaction: {
            async create({ args, query }) {
              createCalls += 1;
              if (createCalls === 2) {
                throw new Error('simulated insert failure');
              }
              return query(args);
            },
          },
        },
      });

      serviceInternals.prisma = failingPrisma as unknown as PrismaService;
      try {
        const response = await createBulk(cookieA, {
          transactions: [
            bulkRow({ description: 'Rollback one' }),
            bulkRow({ description: 'Rollback two' }),
            bulkRow({ description: 'Rollback three' }),
          ],
        }).expect(500);

        expect(response.body).toEqual({
          success: false,
          message: 'Internal server error',
        });
      } finally {
        serviceInternals.prisma = originalPrisma;
      }

      expect(createCalls).toBe(2);
      expect(await countUserATransactions()).toBe(0);
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/transactions/bulk')
        .set('Origin', allowedOrigin)
        .send({ transactions: [bulkRow()] })
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
      expect(await countUserATransactions()).toBe(0);
    });
  });

  describe('GET /transactions', () => {
    it('returns an empty paginated result with defaults when the user has no transactions', async () => {
      const response = await getTransactions(cookieA).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Transactions retrieved successfully',
        data: {
          transactions: [],
          total: 0,
          page: 1,
          limit: 20,
          totalPages: 0,
        },
      });
    });

    it('lists transactions ordered by transactionDate desc with category summaries and string amounts', async () => {
      const seeded = await seedStandardTransactions();

      const response = await getTransactions(cookieA).expect(200);

      expect(response.body).toMatchObject({
        success: true,
        message: 'Transactions retrieved successfully',
        data: {
          total: 5,
          page: 1,
          limit: 20,
          totalPages: 1,
        },
      });
      const transactions = response.body.data.transactions as Array<
        Record<string, unknown>
      >;
      expect(
        transactions.map((transaction) => transaction.description),
      ).toEqual([
        'Lunch meeting',
        'Monthly salary',
        'Team lunch coffee',
        'Lunch with the team',
        'Lunch previous month',
      ]);
      expect(transactions[0]).toEqual({
        id: seeded.lunchMeeting.id,
        description: 'Lunch meeting',
        amount: '40.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-20',
        categoryId: expenseCategoryA.id,
        category: {
          id: expenseCategoryA.id,
          name: 'Food',
          type: 'EXPENSE',
        },
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(transactions[2]).toMatchObject({
        amount: '12.00',
        categoryId: null,
        category: null,
      });
      expect(transactions[1]).toMatchObject({
        amount: '2500.00',
        type: 'INCOME',
        category: {
          id: incomeCategoryA.id,
          name: 'Salary',
          type: 'INCOME',
        },
      });
      for (const transaction of transactions) {
        expect(transaction).not.toHaveProperty('userId');
        expect(typeof transaction.amount).toBe('string');
      }
    });

    it('combines type, category, date range and search filters', async () => {
      const seeded = await seedStandardTransactions();

      const response = await getTransactions(
        cookieA,
        `?type=EXPENSE&categoryId=${expenseCategoryA.id}&startDate=2026-12-01&endDate=2026-12-20&search=lunch`,
      ).expect(200);

      expect(response.body.data).toMatchObject({
        total: 2,
        page: 1,
        limit: 20,
        totalPages: 1,
      });
      expect(
        (response.body.data.transactions as Array<Record<string, unknown>>).map(
          (transaction) => transaction.id,
        ),
      ).toEqual([seeded.lunchMeeting.id, seeded.lunchExpense.id]);
      expect(response.body.data.transactions[0]).toMatchObject({
        amount: '40.00',
        category: {
          id: expenseCategoryA.id,
          name: 'Food',
          type: 'EXPENSE',
        },
      });
    });

    it('treats startDate and endDate as inclusive UTC date boundaries', async () => {
      const seeded = await seedStandardTransactions();

      const bounded = await getTransactions(
        cookieA,
        '?startDate=2026-12-10&endDate=2026-12-15',
      ).expect(200);
      expect(
        (bounded.body.data.transactions as Array<Record<string, unknown>>).map(
          (transaction) => transaction.id,
        ),
      ).toEqual([seeded.salary.id, seeded.teamLunch.id]);
      expect(bounded.body.data.total).toBe(2);

      const singleDay = await getTransactions(
        cookieA,
        '?startDate=2026-12-10&endDate=2026-12-10',
      ).expect(200);
      expect(
        (
          singleDay.body.data.transactions as Array<Record<string, unknown>>
        ).map((transaction) => transaction.id),
      ).toEqual([seeded.teamLunch.id]);
      expect(singleDay.body.data.total).toBe(1);

      const startOnly = await getTransactions(
        cookieA,
        '?startDate=2026-12-15',
      ).expect(200);
      expect(
        (
          startOnly.body.data.transactions as Array<Record<string, unknown>>
        ).map((transaction) => transaction.id),
      ).toEqual([seeded.lunchMeeting.id, seeded.salary.id]);

      const endOnly = await getTransactions(
        cookieA,
        '?endDate=2026-12-05',
      ).expect(200);
      expect(
        (endOnly.body.data.transactions as Array<Record<string, unknown>>).map(
          (transaction) => transaction.id,
        ),
      ).toEqual([seeded.lunchExpense.id, seeded.oldLunch.id]);
    });

    it('searches descriptions case-insensitively, trims input and ignores blank searches', async () => {
      const seeded = await seedStandardTransactions();

      const searched = await getTransactions(
        cookieA,
        `?search=${encodeURIComponent('  LUNCH  ')}`,
      ).expect(200);
      expect(searched.body.data.total).toBe(4);
      expect(
        (searched.body.data.transactions as Array<Record<string, unknown>>).map(
          (transaction) => transaction.id,
        ),
      ).toEqual([
        seeded.lunchMeeting.id,
        seeded.teamLunch.id,
        seeded.lunchExpense.id,
        seeded.oldLunch.id,
      ]);

      const blank = await getTransactions(
        cookieA,
        `?search=${encodeURIComponent('   ')}`,
      ).expect(200);
      expect(blank.body.data.total).toBe(5);

      const noMatches = await getTransactions(
        cookieA,
        '?search=nonexistentterm',
      ).expect(200);
      expect(noMatches.body.data).toEqual({
        transactions: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
      });
    });

    it('treats LIKE wildcard characters in search as literal text', async () => {
      const percent = await seedTransaction({
        description: '50% discount',
        amount: '10.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
      });
      const underscore = await seedTransaction({
        description: 'snake_case note',
        amount: '11.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
      });
      const backslash = await seedTransaction({
        description: 'path\\name',
        amount: '12.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
      });
      await seedTransaction({
        description: 'plain description',
        amount: '13.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
      });

      const search = async (term: string) => {
        const response = await getTransactions(
          cookieA,
          `?search=${encodeURIComponent(term)}`,
        ).expect(200);
        return (response.body.data.transactions as Array<{ id: string }>).map(
          (transaction) => transaction.id,
        );
      };

      await expect(search('%')).resolves.toEqual([percent.id]);
      await expect(search('_')).resolves.toEqual([underscore.id]);
      await expect(search('\\')).resolves.toEqual([backslash.id]);
      await expect(search('50%')).resolves.toEqual([percent.id]);
      await expect(search('snake_case')).resolves.toEqual([underscore.id]);
      await expect(search('path\\name')).resolves.toEqual([backslash.id]);
    });

    it('paginates results and reports totals for every page', async () => {
      const seeded = await seedStandardTransactions();
      const expectedOrder = [
        seeded.lunchMeeting.id,
        seeded.salary.id,
        seeded.teamLunch.id,
        seeded.lunchExpense.id,
        seeded.oldLunch.id,
      ];
      const idsOf = (body: { data: { transactions: Array<{ id: string }> } }) =>
        body.data.transactions.map((transaction) => transaction.id);

      const first = await getTransactions(cookieA, '?page=1&limit=2').expect(
        200,
      );
      expect(first.body.data).toMatchObject({
        total: 5,
        page: 1,
        limit: 2,
        totalPages: 3,
      });
      expect(idsOf(first.body)).toEqual(expectedOrder.slice(0, 2));

      const second = await getTransactions(cookieA, '?page=2&limit=2').expect(
        200,
      );
      expect(second.body.data).toMatchObject({
        total: 5,
        page: 2,
        limit: 2,
        totalPages: 3,
      });
      expect(idsOf(second.body)).toEqual(expectedOrder.slice(2, 4));

      const third = await getTransactions(cookieA, '?page=3&limit=2').expect(
        200,
      );
      expect(third.body.data).toMatchObject({
        total: 5,
        page: 3,
        limit: 2,
        totalPages: 3,
      });
      expect(idsOf(third.body)).toEqual(expectedOrder.slice(4));

      const beyond = await getTransactions(cookieA, '?page=4&limit=2').expect(
        200,
      );
      expect(beyond.body.data).toEqual({
        transactions: [],
        total: 5,
        page: 4,
        limit: 2,
        totalPages: 3,
      });
    });

    it('returns an empty page for an extremely large page number instead of failing', async () => {
      await seedStandardTransactions();
      const page = 100000000000000000;

      const response = await getTransactions(cookieA, `?page=${page}`).expect(
        200,
      );

      expect(response.body.data).toEqual({
        transactions: [],
        total: 5,
        page,
        limit: 20,
        totalPages: 1,
      });
    });

    it('accepts the maximum page size of 100', async () => {
      await seedStandardTransactions();

      const response = await getTransactions(cookieA, '?limit=100').expect(200);

      expect(response.body.data).toMatchObject({
        total: 5,
        page: 1,
        limit: 100,
        totalPages: 1,
      });
    });

    it('supports sorting by transactionDate or createdAt in both directions', async () => {
      const firstDate = await seedTransaction({
        description: 'First date',
        amount: '10.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-01',
        createdAt: new Date('2026-12-03T00:00:00.000Z'),
      });
      const secondDate = await seedTransaction({
        description: 'Second date',
        amount: '20.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-03',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      const middleDate = await seedTransaction({
        description: 'Middle date',
        amount: '30.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-02',
        createdAt: new Date('2026-12-02T00:00:00.000Z'),
      });
      const descriptionsOf = async (query: string) => {
        const response = await getTransactions(cookieA, query).expect(200);
        return (
          response.body.data.transactions as Array<{ description: string }>
        ).map((transaction) => transaction.description);
      };

      await expect(descriptionsOf('')).resolves.toEqual([
        'Second date',
        'Middle date',
        'First date',
      ]);
      await expect(
        descriptionsOf('?sortBy=transactionDate&sortOrder=asc'),
      ).resolves.toEqual(['First date', 'Middle date', 'Second date']);
      await expect(
        descriptionsOf('?sortBy=createdAt&sortOrder=asc'),
      ).resolves.toEqual(['Second date', 'Middle date', 'First date']);
      await expect(descriptionsOf('?sortBy=createdAt')).resolves.toEqual([
        'First date',
        'Middle date',
        'Second date',
      ]);
      await expect(
        descriptionsOf('?sortBy=createdAt&sortOrder=desc'),
      ).resolves.toEqual(['First date', 'Middle date', 'Second date']);
      expect([firstDate.id, secondDate.id, middleDate.id]).toHaveLength(3);
    });

    it('rejects invalid filter, pagination and sorting parameters with 400', async () => {
      const cases: Array<[string, { field: string; message: string }]> = [
        ['?page=0', { field: 'page', message: 'Page must be at least 1' }],
        ['?page=abc', { field: 'page', message: 'Page must be an integer' }],
        ['?page=1.5', { field: 'page', message: 'Page must be an integer' }],
        ['?limit=0', { field: 'limit', message: 'Limit must be at least 1' }],
        [
          '?limit=101',
          { field: 'limit', message: 'Limit must not exceed 100' },
        ],
        ['?limit=abc', { field: 'limit', message: 'Limit must be an integer' }],
        [
          '?sortBy=amount',
          {
            field: 'sortBy',
            message: 'Sort by must be one of: transactionDate, createdAt',
          },
        ],
        [
          '?sortOrder=ASC',
          {
            field: 'sortOrder',
            message: 'Sort order must be one of: asc, desc',
          },
        ],
        [
          '?type=TRANSFER',
          { field: 'type', message: 'Type must be one of: INCOME, EXPENSE' },
        ],
        [
          '?categoryId=not-a-uuid',
          {
            field: 'categoryId',
            message: 'Category ID must be a valid UUID',
          },
        ],
        [
          '?startDate=17-12-2026',
          {
            field: 'startDate',
            message: 'Transaction date must use the YYYY-MM-DD format',
          },
        ],
        [
          '?startDate=2026-02-30',
          {
            field: 'startDate',
            message: 'Transaction date must be a valid calendar date',
          },
        ],
        [
          '?endDate=2026-02-30',
          {
            field: 'endDate',
            message: 'Transaction date must be a valid calendar date',
          },
        ],
        [
          '?startDate=2026-12-31&endDate=2026-12-01',
          {
            field: 'endDate',
            message: 'Start date must not be after end date',
          },
        ],
        [
          `?search=${'a'.repeat(256)}`,
          {
            field: 'search',
            message: 'Search must not exceed 255 characters',
          },
        ],
        [
          '?page=1&page=2',
          { field: 'page', message: 'Page must be an integer' },
        ],
        [
          '?type=EXPENSE&type=INCOME',
          { field: 'type', message: 'Type must be one of: INCOME, EXPENSE' },
        ],
        [
          '?startDate=2026-12-01&startDate=2026-12-02',
          {
            field: 'startDate',
            message: 'Transaction date must use the YYYY-MM-DD format',
          },
        ],
        [
          '?search=a&search=b',
          { field: 'search', message: 'Search must be a string' },
        ],
        [
          `?userId=${userB.id}`,
          { field: 'userId', message: 'property userId should not exist' },
        ],
      ];

      for (const [query, expectedError] of cases) {
        const response = await getTransactions(cookieA, query).expect(400);
        expect(response.body).toEqual({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([expectedError]),
        });
      }
    });

    it('isolates list results per authenticated user, including category filters', async () => {
      const ownTransaction = await seedTransaction({
        description: 'Owner visible transaction',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });
      const otherTransaction = await seedTransaction({
        userId: userB.id,
        description: 'Secret other user transaction',
        amount: '99.99',
        type: 'EXPENSE',
        transactionDate: '2026-12-18',
        categoryId: expenseCategoryB.id,
      });
      const cookieB = await loginCookie(userBEmail);

      const listA = await getTransactions(cookieA).expect(200);
      expect(listA.body.data).toMatchObject({
        total: 1,
        totalPages: 1,
      });
      expect(
        (listA.body.data.transactions as Array<Record<string, unknown>>).map(
          (transaction) => transaction.id,
        ),
      ).toEqual([ownTransaction.id]);
      expect(listA.text).not.toContain('Secret other user transaction');

      const listB = await getTransactions(cookieB).expect(200);
      expect(
        (listB.body.data.transactions as Array<Record<string, unknown>>).map(
          (transaction) => transaction.id,
        ),
      ).toEqual([otherTransaction.id]);
      expect(listB.text).not.toContain('Owner visible transaction');

      const otherCategoryFilter = await getTransactions(
        cookieA,
        `?categoryId=${expenseCategoryB.id}`,
      ).expect(200);
      expect(otherCategoryFilter.body.data).toEqual({
        transactions: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
      });

      const otherSearch = await getTransactions(
        cookieA,
        '?search=Secret',
      ).expect(200);
      expect(otherSearch.body.data.total).toBe(0);
      expect(otherSearch.text).not.toContain('Secret other user transaction');
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/transactions')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });
  });

  describe('GET /transactions/:id', () => {
    it('retrieves an owned transaction with category summary and string amount', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const response = await getTransaction(cookieA, seeded.id).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Transaction retrieved successfully',
        data: {
          transaction: {
            id: seeded.id,
            description: 'Lunch with the team',
            amount: '25.50',
            type: 'EXPENSE',
            transactionDate: '2026-12-17',
            categoryId: expenseCategoryA.id,
            category: {
              id: expenseCategoryA.id,
              name: 'Food',
              type: 'EXPENSE',
            },
            createdAt: expect.stringMatching(
              /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
            ),
            updatedAt: expect.stringMatching(
              /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
            ),
          },
        },
      });
      expect(response.body.data.transaction).not.toHaveProperty('userId');
    });

    it('retrieves an uncategorized transaction with null category fields', async () => {
      const seeded = await seedTransaction({
        description: 'Uncategorized expense',
        amount: '5.00',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: null,
      });

      const response = await getTransaction(cookieA, seeded.id).expect(200);

      expect(response.body.data.transaction).toMatchObject({
        id: seeded.id,
        description: 'Uncategorized expense',
        amount: '5.00',
        categoryId: null,
        category: null,
      });
    });

    it('returns 404 for a missing transaction UUID', async () => {
      const response = await getTransaction(
        cookieA,
        '11111111-1111-4111-8111-111111111111',
      ).expect(404);

      expect(response.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
    });

    it("returns 404 without leaking data for another user's transaction", async () => {
      const otherTransaction = await seedTransaction({
        userId: userB.id,
        description: 'Secret other user transaction',
        amount: '99.99',
        type: 'EXPENSE',
        transactionDate: '2026-12-18',
        categoryId: expenseCategoryB.id,
      });
      const cookieB = await loginCookie(userBEmail);

      const forbidden = await getTransaction(
        cookieA,
        otherTransaction.id,
      ).expect(404);
      expect(forbidden.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
      expect(forbidden.text).not.toContain('Secret other user transaction');
      expect(forbidden.text).not.toContain('99.99');

      const allowed = await getTransaction(cookieB, otherTransaction.id).expect(
        200,
      );
      expect(allowed.body.data.transaction).toMatchObject({
        id: otherTransaction.id,
        description: 'Secret other user transaction',
        amount: '99.99',
      });
    });

    it('rejects an invalid transaction UUID with 400', async () => {
      const response = await getTransaction(cookieA, 'not-a-uuid').expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'id',
            message: 'Transaction ID must be a valid UUID',
          },
        ],
      });
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/transactions/8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });
  });

  describe('PATCH /transactions/:id', () => {
    it('updates all supplied fields and returns the updated transaction', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const response = await updateTransaction(cookieA, seeded.id, {
        description: '  Updated salary  ',
        amount: 150.5,
        type: 'INCOME',
        transactionDate: '2026-12-18',
        categoryId: incomeCategoryA.id,
      }).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Transaction updated successfully',
        data: {
          transaction: {
            id: seeded.id,
            description: 'Updated salary',
            amount: '150.50',
            type: 'INCOME',
            transactionDate: '2026-12-18',
            categoryId: incomeCategoryA.id,
            category: {
              id: incomeCategoryA.id,
              name: 'Salary',
              type: 'INCOME',
            },
            createdAt: seeded.createdAt.toISOString(),
            updatedAt: expect.any(String),
          },
        },
      });
      expect(response.body.data.transaction).not.toHaveProperty('userId');

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        description: 'Updated salary',
        type: 'INCOME',
        categoryId: incomeCategoryA.id,
      });
      expect(stored.amount.toFixed(2)).toBe('150.50');
      expect(stored.transactionDate.toISOString().slice(0, 10)).toBe(
        '2026-12-18',
      );
    });

    it('partially updates supplied fields while preserving omitted values', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const descriptionUpdate = await updateTransaction(cookieA, seeded.id, {
        description: '  Team dinner  ',
      }).expect(200);
      expect(descriptionUpdate.body.data.transaction).toMatchObject({
        id: seeded.id,
        description: 'Team dinner',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
        category: {
          id: expenseCategoryA.id,
          name: 'Food',
          type: 'EXPENSE',
        },
      });

      const amountUpdate = await updateTransaction(cookieA, seeded.id, {
        amount: 42.75,
      }).expect(200);
      expect(amountUpdate.body.data.transaction).toMatchObject({
        description: 'Team dinner',
        amount: '42.75',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const categoryRemoval = await updateTransaction(cookieA, seeded.id, {
        categoryId: null,
      }).expect(200);
      expect(categoryRemoval.body.data.transaction).toMatchObject({
        description: 'Team dinner',
        amount: '42.75',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: null,
        category: null,
      });

      const typeChange = await updateTransaction(cookieA, seeded.id, {
        type: 'INCOME',
      }).expect(200);
      expect(typeChange.body.data.transaction).toMatchObject({
        description: 'Team dinner',
        amount: '42.75',
        type: 'INCOME',
        transactionDate: '2026-12-17',
        categoryId: null,
        category: null,
      });

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        description: 'Team dinner',
        type: 'INCOME',
        categoryId: null,
      });
      expect(stored.amount.toFixed(2)).toBe('42.75');
    });

    it('requires a compatible category or explicit removal when changing type of a categorized transaction', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const rejected = await updateTransaction(cookieA, seeded.id, {
        type: 'INCOME',
      }).expect(400);
      expect(rejected.body).toEqual({
        success: false,
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      });

      const unchanged = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(unchanged).toMatchObject({
        type: 'EXPENSE',
        categoryId: expenseCategoryA.id,
        description: 'Lunch with the team',
      });

      const withCompatibleCategory = await updateTransaction(
        cookieA,
        seeded.id,
        {
          type: 'INCOME',
          categoryId: incomeCategoryA.id,
        },
      ).expect(200);
      expect(withCompatibleCategory.body.data.transaction).toMatchObject({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'INCOME',
        transactionDate: '2026-12-17',
        categoryId: incomeCategoryA.id,
        category: {
          id: incomeCategoryA.id,
          name: 'Salary',
          type: 'INCOME',
        },
      });
    });

    it('allows changing type and explicitly removing the category with null', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const response = await updateTransaction(cookieA, seeded.id, {
        type: 'INCOME',
        categoryId: null,
      }).expect(200);

      expect(response.body.data.transaction).toMatchObject({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'INCOME',
        transactionDate: '2026-12-17',
        categoryId: null,
        category: null,
      });
      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(stored).toMatchObject({ type: 'INCOME', categoryId: null });
    });

    it('rejects category type mismatches and missing or unowned categories', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const mismatchExistingType = await updateTransaction(cookieA, seeded.id, {
        categoryId: incomeCategoryA.id,
      }).expect(400);
      expect(mismatchExistingType.body).toEqual({
        success: false,
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      });

      const mismatchNewType = await updateTransaction(cookieA, seeded.id, {
        type: 'INCOME',
        categoryId: expenseCategoryA.id,
      }).expect(400);
      expect(mismatchNewType.body).toEqual({
        success: false,
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      });

      const missingCategory = await updateTransaction(cookieA, seeded.id, {
        categoryId: missingCategoryId,
      }).expect(404);
      expect(missingCategory.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });

      const otherUserCategory = await updateTransaction(cookieA, seeded.id, {
        categoryId: expenseCategoryB.id,
      }).expect(404);
      expect(otherUserCategory.body).toEqual({
        success: false,
        message: CATEGORY_NOT_FOUND_MESSAGE,
      });
      expect(otherUserCategory.text).not.toContain('Food');

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(stored).toMatchObject({
        description: 'Lunch with the team',
        type: 'EXPENSE',
        categoryId: expenseCategoryA.id,
      });
      expect(stored.amount.toFixed(2)).toBe('25.50');
    });

    it('rejects invalid updates without modifying the transaction', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const empty = await updateTransaction(cookieA, seeded.id, {}).expect(400);
      expect(empty.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'description',
            message: 'At least one field must be provided',
          },
        ]),
      });

      const cases: Array<
        [Record<string, unknown>, { field: string; message: string }]
      > = [
        [
          { description: '   ' },
          { field: 'description', message: 'Description must not be empty' },
        ],
        [
          { description: 'a'.repeat(256) },
          {
            field: 'description',
            message: 'Description must not exceed 255 characters',
          },
        ],
        [
          { description: null },
          { field: 'description', message: 'Description must be a string' },
        ],
        [
          { amount: 0 },
          { field: 'amount', message: 'Amount must be greater than 0' },
        ],
        [
          { amount: -10 },
          { field: 'amount', message: 'Amount must be greater than 0' },
        ],
        [
          { amount: 1e-7 },
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
        [
          { amount: 2e-7 },
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
        [
          { amount: 1e-8 },
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
        [
          { amount: 12.345 },
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
        [
          { amount: '25.50' },
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
        [
          { amount: 10000000000 },
          {
            field: 'amount',
            message: 'Amount must not exceed 9999999999.99',
          },
        ],
        [
          { amount: null },
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
        [
          { type: 'TRANSFER' },
          { field: 'type', message: 'Type must be one of: INCOME, EXPENSE' },
        ],
        [
          { type: null },
          { field: 'type', message: 'Type must be one of: INCOME, EXPENSE' },
        ],
        [
          { transactionDate: '17-12-2026' },
          {
            field: 'transactionDate',
            message: 'Transaction date must use the YYYY-MM-DD format',
          },
        ],
        [
          { transactionDate: '2026-02-30' },
          {
            field: 'transactionDate',
            message: 'Transaction date must be a valid calendar date',
          },
        ],
        [
          { transactionDate: null },
          {
            field: 'transactionDate',
            message: 'Transaction date must use the YYYY-MM-DD format',
          },
        ],
        [
          { categoryId: 'not-a-uuid' },
          {
            field: 'categoryId',
            message: 'Category ID must be a valid UUID',
          },
        ],
        [
          { description: 'Updated description', userId: userB.id },
          { field: 'userId', message: 'property userId should not exist' },
        ],
      ];

      for (const [payload, expectedError] of cases) {
        const response = await updateTransaction(
          cookieA,
          seeded.id,
          payload,
        ).expect(400);
        expect(response.body).toEqual({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([expectedError]),
        });
      }

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(stored).toMatchObject({
        userId: userA.id,
        description: 'Lunch with the team',
        type: 'EXPENSE',
        categoryId: expenseCategoryA.id,
      });
      expect(stored.amount.toFixed(2)).toBe('25.50');
      expect(stored.transactionDate.toISOString().slice(0, 10)).toBe(
        '2026-12-17',
      );
    });

    it('rejects an invalid transaction UUID and returns 404 for a missing transaction', async () => {
      const invalidId = await updateTransaction(cookieA, 'not-a-uuid', {
        description: 'Updated',
      }).expect(400);
      expect(invalidId.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'id',
            message: 'Transaction ID must be a valid UUID',
          },
        ],
      });

      const missing = await updateTransaction(
        cookieA,
        '11111111-1111-4111-8111-111111111111',
        { description: 'Updated' },
      ).expect(404);
      expect(missing.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
    });

    it("never updates another user's transaction", async () => {
      const otherTransaction = await seedTransaction({
        userId: userB.id,
        description: 'Secret other user transaction',
        amount: '99.99',
        type: 'EXPENSE',
        transactionDate: '2026-12-18',
        categoryId: expenseCategoryB.id,
      });
      const cookieB = await loginCookie(userBEmail);

      const forbidden = await updateTransaction(cookieA, otherTransaction.id, {
        description: 'Hijacked',
        amount: 1,
      }).expect(404);
      expect(forbidden.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
      expect(forbidden.text).not.toContain('Secret other user transaction');

      const stillOwned = await prisma.transaction.findUniqueOrThrow({
        where: { id: otherTransaction.id },
      });
      expect(stillOwned).toMatchObject({
        userId: userB.id,
        description: 'Secret other user transaction',
        categoryId: expenseCategoryB.id,
      });
      expect(stillOwned.amount.toFixed(2)).toBe('99.99');

      const ownerUpdate = await updateTransaction(
        cookieB,
        otherTransaction.id,
        {
          description: 'Updated by owner',
        },
      ).expect(200);
      expect(ownerUpdate.body.data.transaction).toMatchObject({
        id: otherTransaction.id,
        description: 'Updated by owner',
        amount: '99.99',
        categoryId: expenseCategoryB.id,
      });
    });

    it('requires authentication and a trusted origin', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const unauthenticated = await request(app.getHttpServer())
        .patch(`/api/v1/transactions/${seeded.id}`)
        .set('Origin', allowedOrigin)
        .send({ description: 'Updated' })
        .expect(401);
      expect(unauthenticated.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const missingOrigin = await request(app.getHttpServer())
        .patch(`/api/v1/transactions/${seeded.id}`)
        .set('Cookie', cookieA)
        .send({ description: 'Updated' })
        .expect(403);
      expect(missingOrigin.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: seeded.id },
      });
      expect(stored.description).toBe('Lunch with the team');
    });
  });

  describe('DELETE /transactions/:id', () => {
    it("deletes the authenticated user's transaction with 204 and no response body", async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const response = await deleteTransaction(cookieA, seeded.id).expect(204);
      expect(response.text).toBe('');
      expect(response.headers['content-type']).toBeUndefined();

      await expect(
        prisma.transaction.findUnique({ where: { id: seeded.id } }),
      ).resolves.toBeNull();

      const followUp = await getTransaction(cookieA, seeded.id).expect(404);
      expect(followUp.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });

      const secondDelete = await deleteTransaction(cookieA, seeded.id).expect(
        404,
      );
      expect(secondDelete.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
    });

    it('returns 404 when deleting a nonexistent transaction', async () => {
      const response = await deleteTransaction(
        cookieA,
        '11111111-1111-4111-8111-111111111111',
      ).expect(404);

      expect(response.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
    });

    it("never deletes another user's transaction", async () => {
      const otherTransaction = await seedTransaction({
        userId: userB.id,
        description: 'Secret other user transaction',
        amount: '99.99',
        type: 'EXPENSE',
        transactionDate: '2026-12-18',
        categoryId: expenseCategoryB.id,
      });
      const cookieB = await loginCookie(userBEmail);

      const forbidden = await deleteTransaction(
        cookieA,
        otherTransaction.id,
      ).expect(404);
      expect(forbidden.body).toEqual({
        success: false,
        message: 'Transaction not found',
      });
      expect(forbidden.text).not.toContain('Secret other user transaction');

      await expect(
        prisma.transaction.findUnique({ where: { id: otherTransaction.id } }),
      ).resolves.not.toBeNull();

      await deleteTransaction(cookieB, otherTransaction.id).expect(204);
      await expect(
        prisma.transaction.findUnique({ where: { id: otherTransaction.id } }),
      ).resolves.toBeNull();
    });

    it('rejects an invalid transaction UUID with 400', async () => {
      const response = await deleteTransaction(cookieA, 'not-a-uuid').expect(
        400,
      );

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'id',
            message: 'Transaction ID must be a valid UUID',
          },
        ],
      });
    });

    it('requires authentication and a trusted origin', async () => {
      const seeded = await seedTransaction({
        description: 'Lunch with the team',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2026-12-17',
        categoryId: expenseCategoryA.id,
      });

      const unauthenticated = await request(app.getHttpServer())
        .delete(`/api/v1/transactions/${seeded.id}`)
        .set('Origin', allowedOrigin)
        .expect(401);
      expect(unauthenticated.body).toEqual({
        success: false,
        message: 'Authentication required',
      });

      const missingOrigin = await request(app.getHttpServer())
        .delete(`/api/v1/transactions/${seeded.id}`)
        .set('Cookie', cookieA)
        .expect(403);
      expect(missingOrigin.body).toEqual({
        success: false,
        message: 'Request origin is not allowed',
      });

      await expect(
        prisma.transaction.findUnique({ where: { id: seeded.id } }),
      ).resolves.not.toBeNull();
    });
  });
});
