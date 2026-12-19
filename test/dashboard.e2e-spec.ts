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

const TEST_EMAIL_DOMAIN = '@dashboard-e2e.example';
const TEST_PASSWORD = 'SecurePassword123!';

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

const formatUtcDate = (date: Date): string => date.toISOString().slice(0, 10);

/** Calendar-month boundaries relative to the current UTC date. */
function currentUtcMonthDates() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return {
    firstDay: formatUtcDate(new Date(Date.UTC(year, month, 1))),
    lastDay: formatUtcDate(new Date(Date.UTC(year, month + 1, 0))),
    previousMonthLastDay: formatUtcDate(new Date(Date.UTC(year, month, 0))),
    nextMonthFirstDay: formatUtcDate(new Date(Date.UTC(year, month + 1, 1))),
  };
}

interface SeedTransactionInput {
  userId?: string;
  description: string;
  amount: string;
  type: 'INCOME' | 'EXPENSE';
  transactionDate: string;
  categoryId?: string | null;
  createdAt?: string;
}

interface SeedCategoryInput {
  userId?: string;
  name: string;
  type?: 'INCOME' | 'EXPENSE';
}

describe('Dashboard (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let userA: { id: string };
  let userB: { id: string };
  let cookieA: string;
  let cookieB: string;

  const loginCookie = async (email: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    return `access_token=${accessTokenFrom(response)}`;
  };

  const seedTransaction = async (input: SeedTransactionInput) => {
    await prisma.transaction.create({
      data: {
        userId: input.userId ?? userA.id,
        description: input.description,
        amount: input.amount,
        type: input.type,
        transactionDate: new Date(`${input.transactionDate}T00:00:00.000Z`),
        categoryId: input.categoryId ?? null,
        ...(input.createdAt ? { createdAt: new Date(input.createdAt) } : {}),
      },
    });
  };

  const seedCategory = async (input: SeedCategoryInput) =>
    prisma.category.create({
      data: {
        userId: input.userId ?? userA.id,
        name: input.name,
        type: input.type ?? 'EXPENSE',
      },
      select: { id: true, name: true, type: true },
    });

  const getSummary = (cookie: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/v1/dashboard/summary${query}`)
      .set('Cookie', cookie);

  const getMonthlyReport = (cookie: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/v1/dashboard/monthly${query}`)
      .set('Cookie', cookie);

  const getCategorySpending = (cookie: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/v1/dashboard/categories${query}`)
      .set('Cookie', cookie);

  const getRecentTransactions = (cookie: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/v1/dashboard/recent${query}`)
      .set('Cookie', cookie);

  const deleteTestTransactions = async (): Promise<void> => {
    await prisma.transaction.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
  };

  const deleteTestCategories = async (): Promise<void> => {
    await prisma.category.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
  };

  const deleteTestData = async (): Promise<void> => {
    await deleteTestTransactions();
    await deleteTestCategories();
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
    await deleteTestData();

    const passwordHash = await hash(TEST_PASSWORD, PASSWORD_HASH_OPTIONS);
    userA = await prisma.user.create({
      data: {
        name: 'Dashboard Owner',
        email: userAEmail,
        password: passwordHash,
      },
      select: { id: true },
    });
    userB = await prisma.user.create({
      data: { name: 'Other User', email: userBEmail, password: passwordHash },
      select: { id: true },
    });

    cookieA = await loginCookie(userAEmail);
    cookieB = await loginCookie(userBEmail);
  });

  beforeEach(async () => {
    await deleteTestTransactions();
    await deleteTestCategories();
  });

  afterAll(async () => {
    await deleteTestData();
    vi.unstubAllEnvs();
    await app.close();
  });

  it('requires authentication', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .expect(401);

    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required',
    });
  });

  it('returns zero totals for a user with no transactions', async () => {
    const response = await getSummary(cookieA).expect(200);

    expect(response.body).toEqual({
      success: true,
      message: 'Dashboard summary retrieved successfully',
      data: {
        totalIncome: '0.00',
        totalExpenses: '0.00',
        balance: '0.00',
        monthlyIncome: '0.00',
        monthlyExpenses: '0.00',
        monthlyBalance: '0.00',
      },
    });
  });

  it('returns income-only totals', async () => {
    const { firstDay } = currentUtcMonthDates();
    await seedTransaction({
      description: 'Monthly salary',
      amount: '2500.00',
      type: 'INCOME',
      transactionDate: firstDay,
    });

    const response = await getSummary(cookieA).expect(200);

    expect(response.body.data).toEqual({
      totalIncome: '2500.00',
      totalExpenses: '0.00',
      balance: '2500.00',
      monthlyIncome: '2500.00',
      monthlyExpenses: '0.00',
      monthlyBalance: '2500.00',
    });
  });

  it('returns expense-only totals with a negative balance', async () => {
    const { lastDay } = currentUtcMonthDates();
    await seedTransaction({
      description: 'Team lunch',
      amount: '25.50',
      type: 'EXPENSE',
      transactionDate: lastDay,
    });

    const response = await getSummary(cookieA).expect(200);

    expect(response.body.data).toEqual({
      totalIncome: '0.00',
      totalExpenses: '25.50',
      balance: '-25.50',
      monthlyIncome: '0.00',
      monthlyExpenses: '25.50',
      monthlyBalance: '-25.50',
    });
  });

  it('calculates all-time and current-month totals when income and expenses exist', async () => {
    const { firstDay, lastDay, previousMonthLastDay } = currentUtcMonthDates();
    await seedTransaction({
      description: 'Previous salary',
      amount: '500.00',
      type: 'INCOME',
      transactionDate: previousMonthLastDay,
    });
    await seedTransaction({
      description: 'Previous rent',
      amount: '100.00',
      type: 'EXPENSE',
      transactionDate: previousMonthLastDay,
    });
    await seedTransaction({
      description: 'Current salary',
      amount: '2500.00',
      type: 'INCOME',
      transactionDate: firstDay,
    });
    await seedTransaction({
      description: 'Current lunch',
      amount: '25.50',
      type: 'EXPENSE',
      transactionDate: lastDay,
    });

    const response = await getSummary(cookieA).expect(200);

    expect(response.body.data).toEqual({
      totalIncome: '3000.00',
      totalExpenses: '125.50',
      balance: '2874.50',
      monthlyIncome: '2500.00',
      monthlyExpenses: '25.50',
      monthlyBalance: '2474.50',
    });
  });

  it('includes the first and last day of the UTC month and excludes adjacent months', async () => {
    const { firstDay, lastDay, previousMonthLastDay, nextMonthFirstDay } =
      currentUtcMonthDates();
    await seedTransaction({
      description: 'Current month income on first day',
      amount: '10.00',
      type: 'INCOME',
      transactionDate: firstDay,
    });
    await seedTransaction({
      description: 'Current month expense on last day',
      amount: '5.00',
      type: 'EXPENSE',
      transactionDate: lastDay,
    });
    await seedTransaction({
      description: 'Previous month income',
      amount: '100.00',
      type: 'INCOME',
      transactionDate: previousMonthLastDay,
    });
    await seedTransaction({
      description: 'Next month expense',
      amount: '50.00',
      type: 'EXPENSE',
      transactionDate: nextMonthFirstDay,
    });

    const response = await getSummary(cookieA).expect(200);

    expect(response.body.data).toEqual({
      totalIncome: '110.00',
      totalExpenses: '55.00',
      balance: '55.00',
      monthlyIncome: '10.00',
      monthlyExpenses: '5.00',
      monthlyBalance: '5.00',
    });
  });

  it("does not include another user's transactions and ignores client-supplied userId values", async () => {
    const { firstDay } = currentUtcMonthDates();
    await seedTransaction({
      description: 'Owner income',
      amount: '100.00',
      type: 'INCOME',
      transactionDate: firstDay,
    });
    await seedTransaction({
      userId: userB.id,
      description: 'Other user income',
      amount: '9999.99',
      type: 'INCOME',
      transactionDate: firstDay,
    });
    await seedTransaction({
      userId: userB.id,
      description: 'Other user expense',
      amount: '500.00',
      type: 'EXPENSE',
      transactionDate: firstDay,
    });

    const ownerResponse = await request(app.getHttpServer())
      .get(`/api/v1/dashboard/summary?userId=${userB.id}`)
      .set('Cookie', cookieA)
      .send({ userId: userB.id })
      .expect(200);

    expect(ownerResponse.body.data).toEqual({
      totalIncome: '100.00',
      totalExpenses: '0.00',
      balance: '100.00',
      monthlyIncome: '100.00',
      monthlyExpenses: '0.00',
      monthlyBalance: '100.00',
    });

    const otherResponse = await getSummary(cookieB).expect(200);
    expect(otherResponse.body.data).toEqual({
      totalIncome: '9999.99',
      totalExpenses: '500.00',
      balance: '9499.99',
      monthlyIncome: '9999.99',
      monthlyExpenses: '500.00',
      monthlyBalance: '9499.99',
    });
  });

  it('serializes monetary totals with exact decimal precision', async () => {
    const { firstDay, lastDay, previousMonthLastDay } = currentUtcMonthDates();
    await seedTransaction({
      description: 'Current income 1',
      amount: '0.10',
      type: 'INCOME',
      transactionDate: firstDay,
    });
    await seedTransaction({
      description: 'Current income 2',
      amount: '0.20',
      type: 'INCOME',
      transactionDate: lastDay,
    });
    await seedTransaction({
      description: 'Current expense 1',
      amount: '10.01',
      type: 'EXPENSE',
      transactionDate: firstDay,
    });
    await seedTransaction({
      description: 'Current expense 2',
      amount: '0.07',
      type: 'EXPENSE',
      transactionDate: lastDay,
    });
    await seedTransaction({
      description: 'Large previous income',
      amount: '9999999999.99',
      type: 'INCOME',
      transactionDate: previousMonthLastDay,
    });
    await seedTransaction({
      description: 'Small previous income',
      amount: '0.01',
      type: 'INCOME',
      transactionDate: previousMonthLastDay,
    });
    await seedTransaction({
      description: 'Previous expense',
      amount: '0.30',
      type: 'EXPENSE',
      transactionDate: previousMonthLastDay,
    });

    const response = await getSummary(cookieA).expect(200);

    expect(response.body.data).toEqual({
      totalIncome: '10000000000.30',
      totalExpenses: '10.38',
      balance: '9999999989.92',
      monthlyIncome: '0.30',
      monthlyExpenses: '10.08',
      monthlyBalance: '-9.78',
    });
    for (const value of Object.values(
      response.body.data as Record<string, unknown>,
    )) {
      expect(typeof value).toBe('string');
    }
  });

  describe('GET /api/v1/dashboard/monthly', () => {
    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/monthly')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('defaults to the current UTC year and all 12 months when year and months are omitted', async () => {
      const currentYear = new Date().getUTCFullYear();
      await seedTransaction({
        description: 'January income',
        amount: '50.00',
        type: 'INCOME',
        transactionDate: `${currentYear}-01-15`,
      });

      const response = await getMonthlyReport(cookieA).expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe(
        'Monthly report retrieved successfully',
      );
      expect(response.body.data.months).toHaveLength(12);
      expect(response.body.data.months[0]).toEqual({
        month: 1,
        year: currentYear,
        totalIncome: '50.00',
        totalExpenses: '0.00',
        balance: '50.00',
      });
      expect(
        response.body.data.months.map(
          (entry: { month: number }) => entry.month,
        ),
      ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(
        response.body.data.months.every(
          (entry: { year: number }) => entry.year === currentYear,
        ),
      ).toBe(true);
    });

    it('returns multiple months in chronological order, including empty months and income-only or expense-only months', async () => {
      await seedTransaction({
        description: 'January salary',
        amount: '150000.00',
        type: 'INCOME',
        transactionDate: '2024-01-15',
      });
      await seedTransaction({
        description: 'January rent',
        amount: '90000.00',
        type: 'EXPENSE',
        transactionDate: '2024-01-31',
      });
      await seedTransaction({
        description: 'March lunch',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2024-03-01',
      });
      await seedTransaction({
        description: 'April refund',
        amount: '10.00',
        type: 'INCOME',
        transactionDate: '2024-04-30',
      });

      const response = await getMonthlyReport(
        cookieA,
        '?year=2024&months=5',
      ).expect(200);

      expect(response.body.data).toEqual({
        months: [
          {
            month: 1,
            year: 2024,
            totalIncome: '150000.00',
            totalExpenses: '90000.00',
            balance: '60000.00',
          },
          {
            month: 2,
            year: 2024,
            totalIncome: '0.00',
            totalExpenses: '0.00',
            balance: '0.00',
          },
          {
            month: 3,
            year: 2024,
            totalIncome: '0.00',
            totalExpenses: '25.50',
            balance: '-25.50',
          },
          {
            month: 4,
            year: 2024,
            totalIncome: '10.00',
            totalExpenses: '0.00',
            balance: '10.00',
          },
          {
            month: 5,
            year: 2024,
            totalIncome: '0.00',
            totalExpenses: '0.00',
            balance: '0.00',
          },
        ],
      });
    });

    it('uses UTC year boundaries and excludes transactions from adjacent years', async () => {
      await seedTransaction({
        description: 'Previous year income',
        amount: '999.99',
        type: 'INCOME',
        transactionDate: '2023-12-31',
      });
      await seedTransaction({
        description: 'First day income',
        amount: '10.00',
        type: 'INCOME',
        transactionDate: '2024-01-01',
      });
      await seedTransaction({
        description: 'Leap day expense',
        amount: '1.00',
        type: 'EXPENSE',
        transactionDate: '2024-02-29',
      });
      await seedTransaction({
        description: 'Last day expense',
        amount: '5.00',
        type: 'EXPENSE',
        transactionDate: '2024-12-31',
      });
      await seedTransaction({
        description: 'Next year income',
        amount: '888.88',
        type: 'INCOME',
        transactionDate: '2025-01-01',
      });

      const response = await getMonthlyReport(cookieA, '?year=2024').expect(
        200,
      );
      const months = response.body.data.months as Array<{
        month: number;
        year: number;
        totalIncome: string;
        totalExpenses: string;
        balance: string;
      }>;

      expect(months).toHaveLength(12);
      expect(months[0]).toEqual({
        month: 1,
        year: 2024,
        totalIncome: '10.00',
        totalExpenses: '0.00',
        balance: '10.00',
      });
      expect(months[1]).toEqual({
        month: 2,
        year: 2024,
        totalIncome: '0.00',
        totalExpenses: '1.00',
        balance: '-1.00',
      });
      expect(months[11]).toEqual({
        month: 12,
        year: 2024,
        totalIncome: '0.00',
        totalExpenses: '5.00',
        balance: '-5.00',
      });

      const limited = await getMonthlyReport(
        cookieA,
        '?year=2024&months=1',
      ).expect(200);
      expect(limited.body.data.months).toEqual([months[0]]);
    });

    it("does not include another user's transactions and rejects client-supplied userId query values", async () => {
      await seedTransaction({
        description: 'Owner income',
        amount: '100.00',
        type: 'INCOME',
        transactionDate: '2024-06-10',
      });
      await seedTransaction({
        userId: userB.id,
        description: 'Other user income',
        amount: '9999.99',
        type: 'INCOME',
        transactionDate: '2024-06-10',
      });
      await seedTransaction({
        userId: userB.id,
        description: 'Other user expense',
        amount: '500.00',
        type: 'EXPENSE',
        transactionDate: '2024-06-10',
      });

      const ownerResponse = await request(app.getHttpServer())
        .get('/api/v1/dashboard/monthly?year=2024&months=6')
        .set('Cookie', cookieA)
        .send({ userId: userB.id })
        .expect(200);

      expect(ownerResponse.body.data.months).toHaveLength(6);
      expect(ownerResponse.body.data.months[5]).toEqual({
        month: 6,
        year: 2024,
        totalIncome: '100.00',
        totalExpenses: '0.00',
        balance: '100.00',
      });

      const queryUserIdResponse = await request(app.getHttpServer())
        .get(`/api/v1/dashboard/monthly?year=2024&months=6&userId=${userB.id}`)
        .set('Cookie', cookieA)
        .expect(400);
      expect(queryUserIdResponse.body).toMatchObject({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          expect.objectContaining({ field: 'userId' }),
        ]),
      });

      const otherResponse = await getMonthlyReport(
        cookieB,
        '?year=2024&months=6',
      ).expect(200);
      expect(otherResponse.body.data.months[5]).toEqual({
        month: 6,
        year: 2024,
        totalIncome: '9999.99',
        totalExpenses: '500.00',
        balance: '9499.99',
      });
    });

    it('serializes monthly monetary totals with exact decimal precision', async () => {
      await seedTransaction({
        description: 'Small current income 1',
        amount: '0.10',
        type: 'INCOME',
        transactionDate: '2025-01-05',
      });
      await seedTransaction({
        description: 'Small current income 2',
        amount: '0.20',
        type: 'INCOME',
        transactionDate: '2025-01-20',
      });
      await seedTransaction({
        description: 'Current expense 1',
        amount: '10.01',
        type: 'EXPENSE',
        transactionDate: '2025-01-10',
      });
      await seedTransaction({
        description: 'Current expense 2',
        amount: '0.07',
        type: 'EXPENSE',
        transactionDate: '2025-01-25',
      });
      await seedTransaction({
        description: 'Large income',
        amount: '9999999999.99',
        type: 'INCOME',
        transactionDate: '2025-02-01',
      });
      await seedTransaction({
        description: 'Small income',
        amount: '0.01',
        type: 'INCOME',
        transactionDate: '2025-02-28',
      });
      await seedTransaction({
        description: 'February expense',
        amount: '0.30',
        type: 'EXPENSE',
        transactionDate: '2025-02-15',
      });

      const response = await getMonthlyReport(
        cookieA,
        '?year=2025&months=2',
      ).expect(200);

      expect(response.body.data.months).toEqual([
        {
          month: 1,
          year: 2025,
          totalIncome: '0.30',
          totalExpenses: '10.08',
          balance: '-9.78',
        },
        {
          month: 2,
          year: 2025,
          totalIncome: '10000000000.00',
          totalExpenses: '0.30',
          balance: '9999999999.70',
        },
      ]);
      for (const entry of response.body.data.months as Array<
        Record<string, unknown>
      >) {
        expect(typeof entry.totalIncome).toBe('string');
        expect(typeof entry.totalExpenses).toBe('string');
        expect(typeof entry.balance).toBe('string');
      }
    });

    it('rejects invalid year and months query parameters', async () => {
      const invalidQueries = [
        { query: '?year=abc', field: 'year' },
        { query: '?year=2024.5', field: 'year' },
        { query: '?year=1969', field: 'year' },
        { query: '?year=2101', field: 'year' },
        { query: '?months=0', field: 'months' },
        { query: '?months=13', field: 'months' },
        { query: '?months=abc', field: 'months' },
        { query: '?months=1.5', field: 'months' },
      ];

      for (const { query, field } of invalidQueries) {
        const response = await getMonthlyReport(cookieA, query).expect(400);
        expect(response.body).toMatchObject({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([expect.objectContaining({ field })]),
        });
      }
    });
  });

  describe('GET /api/v1/dashboard/categories', () => {
    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/categories')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('aggregates expenses across multiple categories and excludes income', async () => {
      const food = await seedCategory({ name: 'Food' });
      const rent = await seedCategory({ name: 'Rent' });
      const income = await seedCategory({ name: 'Salary', type: 'INCOME' });

      await seedTransaction({
        description: 'Groceries',
        amount: '10.00',
        type: 'EXPENSE',
        transactionDate: '2024-05-01',
        categoryId: food.id,
      });
      await seedTransaction({
        description: 'Lunch',
        amount: '20.00',
        type: 'EXPENSE',
        transactionDate: '2024-05-02',
        categoryId: food.id,
      });
      await seedTransaction({
        description: 'Rent',
        amount: '20.00',
        type: 'EXPENSE',
        transactionDate: '2024-05-03',
        categoryId: rent.id,
      });
      await seedTransaction({
        description: 'Salary',
        amount: '500.00',
        type: 'INCOME',
        transactionDate: '2024-05-04',
        categoryId: income.id,
      });

      const response = await getCategorySpending(cookieA).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Category spending retrieved successfully',
        data: {
          totalExpenses: '50.00',
          categories: [
            {
              categoryId: food.id,
              categoryName: 'Food',
              totalAmount: '30.00',
              percentage: '60.00',
            },
            {
              categoryId: rent.id,
              categoryName: 'Rent',
              totalAmount: '20.00',
              percentage: '40.00',
            },
          ],
        },
      });
    });

    it('includes uncategorized expenses as a separate entry when applicable', async () => {
      const food = await seedCategory({ name: 'Food' });
      await seedTransaction({
        description: 'Groceries',
        amount: '30.00',
        type: 'EXPENSE',
        transactionDate: '2024-06-01',
        categoryId: food.id,
      });
      await seedTransaction({
        description: 'Uncategorized expense',
        amount: '10.00',
        type: 'EXPENSE',
        transactionDate: '2024-06-02',
      });

      const response = await getCategorySpending(cookieA).expect(200);

      expect(response.body.data).toEqual({
        totalExpenses: '40.00',
        categories: [
          {
            categoryId: food.id,
            categoryName: 'Food',
            totalAmount: '30.00',
            percentage: '75.00',
          },
          {
            categoryId: null,
            categoryName: 'Uncategorized',
            totalAmount: '10.00',
            percentage: '25.00',
          },
        ],
      });
    });

    it('treats transactions from a deleted category as uncategorized', async () => {
      const deletedCategory = await seedCategory({ name: 'Old Category' });
      await seedTransaction({
        description: 'Formerly categorized expense',
        amount: '12.50',
        type: 'EXPENSE',
        transactionDate: '2024-07-01',
        categoryId: deletedCategory.id,
      });
      await seedTransaction({
        description: 'Already uncategorized expense',
        amount: '7.50',
        type: 'EXPENSE',
        transactionDate: '2024-07-02',
      });

      await prisma.category.delete({ where: { id: deletedCategory.id } });

      const response = await getCategorySpending(cookieA).expect(200);

      expect(response.body.data).toEqual({
        totalExpenses: '20.00',
        categories: [
          {
            categoryId: null,
            categoryName: 'Uncategorized',
            totalAmount: '20.00',
            percentage: '100.00',
          },
        ],
      });
    });

    it('filters by inclusive startDate and endDate bounds', async () => {
      const food = await seedCategory({ name: 'Food' });
      for (const [description, amount, transactionDate] of [
        ['Before range', '10.00', '2024-01-31'],
        ['Range start', '20.00', '2024-02-01'],
        ['Range end', '30.00', '2024-02-29'],
        ['After range', '40.00', '2024-03-01'],
      ] as const) {
        await seedTransaction({
          description,
          amount,
          type: 'EXPENSE',
          transactionDate,
          categoryId: food.id,
        });
      }

      const bounded = await getCategorySpending(
        cookieA,
        '?startDate=2024-02-01&endDate=2024-02-29',
      ).expect(200);
      expect(bounded.body.data).toEqual({
        totalExpenses: '50.00',
        categories: [
          {
            categoryId: food.id,
            categoryName: 'Food',
            totalAmount: '50.00',
            percentage: '100.00',
          },
        ],
      });

      const startOnly = await getCategorySpending(
        cookieA,
        '?startDate=2024-02-01',
      ).expect(200);
      expect(startOnly.body.data.totalExpenses).toBe('90.00');

      const endOnly = await getCategorySpending(
        cookieA,
        '?endDate=2024-02-29',
      ).expect(200);
      expect(endOnly.body.data.totalExpenses).toBe('60.00');

      const singleDay = await getCategorySpending(
        cookieA,
        '?startDate=2024-02-01&endDate=2024-02-01',
      ).expect(200);
      expect(singleDay.body.data.totalExpenses).toBe('20.00');
    });

    it('returns zero totals and no breakdown when there are no expenses', async () => {
      const income = await seedCategory({ name: 'Salary', type: 'INCOME' });
      await seedTransaction({
        description: 'Income only',
        amount: '1000.00',
        type: 'INCOME',
        transactionDate: '2024-08-01',
        categoryId: income.id,
      });

      const response = await getCategorySpending(cookieA).expect(200);

      expect(response.body.data).toEqual({
        totalExpenses: '0.00',
        categories: [],
      });
    });

    it("does not include another user's categories or transactions", async () => {
      const ownerFood = await seedCategory({ name: 'Food' });
      const otherFood = await seedCategory({
        userId: userB.id,
        name: 'Food',
      });
      await seedTransaction({
        description: 'Owner expense',
        amount: '30.00',
        type: 'EXPENSE',
        transactionDate: '2024-09-01',
        categoryId: ownerFood.id,
      });
      await seedTransaction({
        userId: userB.id,
        description: 'Other user categorized expense',
        amount: '999.00',
        type: 'EXPENSE',
        transactionDate: '2024-09-01',
        categoryId: otherFood.id,
      });
      await seedTransaction({
        userId: userB.id,
        description: 'Other user uncategorized expense',
        amount: '100.00',
        type: 'EXPENSE',
        transactionDate: '2024-09-01',
      });

      const ownerResponse = await getCategorySpending(cookieA).expect(200);
      expect(ownerResponse.body.data).toEqual({
        totalExpenses: '30.00',
        categories: [
          {
            categoryId: ownerFood.id,
            categoryName: 'Food',
            totalAmount: '30.00',
            percentage: '100.00',
          },
        ],
      });

      const rejectedUserId = await getCategorySpending(
        cookieA,
        `?userId=${userB.id}`,
      ).expect(400);
      expect(rejectedUserId.body).toMatchObject({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          expect.objectContaining({ field: 'userId' }),
        ]),
      });

      const otherResponse = await getCategorySpending(cookieB).expect(200);
      expect(otherResponse.body.data).toEqual({
        totalExpenses: '1099.00',
        categories: [
          {
            categoryId: otherFood.id,
            categoryName: 'Food',
            totalAmount: '999.00',
            percentage: '90.90',
          },
          {
            categoryId: null,
            categoryName: 'Uncategorized',
            totalAmount: '100.00',
            percentage: '9.10',
          },
        ],
      });
    });

    it('uses decimal arithmetic for totals and rounded percentage shares', async () => {
      const food = await seedCategory({ name: 'Food' });
      const transport = await seedCategory({ name: 'Transport' });
      await seedTransaction({
        description: 'Small food expense 1',
        amount: '0.10',
        type: 'EXPENSE',
        transactionDate: '2024-10-01',
        categoryId: food.id,
      });
      await seedTransaction({
        description: 'Small food expense 2',
        amount: '0.20',
        type: 'EXPENSE',
        transactionDate: '2024-10-02',
        categoryId: food.id,
      });
      await seedTransaction({
        description: 'Small transport expense',
        amount: '0.03',
        type: 'EXPENSE',
        transactionDate: '2024-10-03',
        categoryId: transport.id,
      });

      const response = await getCategorySpending(cookieA).expect(200);

      expect(response.body.data).toEqual({
        totalExpenses: '0.33',
        categories: [
          {
            categoryId: food.id,
            categoryName: 'Food',
            totalAmount: '0.30',
            percentage: '90.91',
          },
          {
            categoryId: transport.id,
            categoryName: 'Transport',
            totalAmount: '0.03',
            percentage: '9.09',
          },
        ],
      });
      for (const category of response.body.data.categories as Array<
        Record<string, unknown>
      >) {
        expect(typeof category.totalAmount).toBe('string');
        expect(typeof category.percentage).toBe('string');
      }
    });

    it('preserves large decimal totals without floating-point loss', async () => {
      const rent = await seedCategory({ name: 'Rent' });
      await seedTransaction({
        description: 'Large rent payment',
        amount: '9999999999.99',
        type: 'EXPENSE',
        transactionDate: '2024-11-01',
        categoryId: rent.id,
      });
      await seedTransaction({
        description: 'Rounding adjustment',
        amount: '0.01',
        type: 'EXPENSE',
        transactionDate: '2024-11-02',
        categoryId: rent.id,
      });

      const response = await getCategorySpending(cookieA).expect(200);

      expect(response.body.data).toEqual({
        totalExpenses: '10000000000.00',
        categories: [
          {
            categoryId: rent.id,
            categoryName: 'Rent',
            totalAmount: '10000000000.00',
            percentage: '100.00',
          },
        ],
      });
    });

    it('rejects invalid dates and invalid date ranges', async () => {
      const invalidQueries = [
        { query: '?startDate=2024/01/01', field: 'startDate' },
        { query: '?startDate=not-a-date', field: 'startDate' },
        { query: '?startDate=2024-02-30', field: 'startDate' },
        { query: '?endDate=2024-13-01', field: 'endDate' },
        { query: '?endDate=2024-02-30', field: 'endDate' },
        {
          query: '?startDate=2024-03-01&endDate=2024-02-29',
          field: 'endDate',
        },
      ];

      for (const { query, field } of invalidQueries) {
        const response = await getCategorySpending(cookieA, query).expect(400);
        expect(response.body).toMatchObject({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([expect.objectContaining({ field })]),
        });
      }

      const invalidRange = await getCategorySpending(
        cookieA,
        '?startDate=2024-03-01&endDate=2024-02-29',
      ).expect(400);
      expect(invalidRange.body.errors).toEqual(
        expect.arrayContaining([
          {
            field: 'endDate',
            message: 'Start date must not be after end date',
          },
        ]),
      );
    });
  });

  describe('GET /api/v1/dashboard/recent', () => {
    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/recent')
        .expect(401);

      expect(response.body).toEqual({
        success: false,
        message: 'Authentication required',
      });
    });

    it('returns an empty list when the user has no transactions', async () => {
      const response = await getRecentTransactions(cookieA).expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Recent transactions retrieved successfully',
        data: { transactions: [] },
      });
    });

    it('orders by transactionDate descending, then createdAt descending, and includes category information', async () => {
      const food = await seedCategory({ name: 'Food' });
      await seedTransaction({
        description: 'Older date',
        amount: '10.00',
        type: 'EXPENSE',
        transactionDate: '2024-05-01',
        categoryId: food.id,
        createdAt: '2024-05-01T10:00:00.000Z',
      });
      await seedTransaction({
        description: 'Same date older created',
        amount: '15.00',
        type: 'EXPENSE',
        transactionDate: '2024-05-03',
        categoryId: food.id,
        createdAt: '2024-05-03T09:00:00.000Z',
      });
      await seedTransaction({
        description: 'Same date newer created',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2024-05-03',
        categoryId: food.id,
        createdAt: '2024-05-03T11:00:00.000Z',
      });
      await seedTransaction({
        description: 'Middle date',
        amount: '20.00',
        type: 'EXPENSE',
        transactionDate: '2024-05-02',
        categoryId: food.id,
        createdAt: '2024-05-02T12:00:00.000Z',
      });

      const response = await getRecentTransactions(cookieA, '?limit=10').expect(
        200,
      );
      const transactions = response.body.data.transactions as Array<
        Record<string, unknown>
      >;

      expect(transactions.map((entry) => entry.description)).toEqual([
        'Same date newer created',
        'Same date older created',
        'Middle date',
        'Older date',
      ]);
      expect(transactions[0]).toMatchObject({
        description: 'Same date newer created',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2024-05-03',
        categoryId: food.id,
        category: {
          id: food.id,
          name: 'Food',
          type: 'EXPENSE',
        },
        createdAt: '2024-05-03T11:00:00.000Z',
      });
      expect(typeof transactions[0].id).toBe('string');
    });

    it('uses a default limit of 5 and honors custom limits within the maximum', async () => {
      for (let day = 1; day <= 7; day += 1) {
        await seedTransaction({
          description: `Transaction ${day}`,
          amount: `${day}.00`,
          type: 'EXPENSE',
          transactionDate: `2024-06-0${day}`,
        });
      }

      const defaultResponse = await getRecentTransactions(cookieA).expect(200);
      expect(
        defaultResponse.body.data.transactions.map(
          (entry: { description: string }) => entry.description,
        ),
      ).toEqual([
        'Transaction 7',
        'Transaction 6',
        'Transaction 5',
        'Transaction 4',
        'Transaction 3',
      ]);

      const limited = await getRecentTransactions(cookieA, '?limit=2').expect(
        200,
      );
      expect(
        limited.body.data.transactions.map(
          (entry: { description: string }) => entry.description,
        ),
      ).toEqual(['Transaction 7', 'Transaction 6']);

      const all = await getRecentTransactions(cookieA, '?limit=20').expect(200);
      expect(all.body.data.transactions).toHaveLength(7);
    });

    it('filters recent transactions to income when type=INCOME', async () => {
      await seedTransaction({
        description: 'Old salary',
        amount: '1000.00',
        type: 'INCOME',
        transactionDate: '2024-07-01',
      });
      await seedTransaction({
        description: 'Lunch expense',
        amount: '25.00',
        type: 'EXPENSE',
        transactionDate: '2024-07-02',
      });
      await seedTransaction({
        description: 'New salary',
        amount: '2000.00',
        type: 'INCOME',
        transactionDate: '2024-07-03',
      });

      const response = await getRecentTransactions(
        cookieA,
        '?type=INCOME',
      ).expect(200);

      expect(response.body.data.transactions).toHaveLength(2);
      expect(
        response.body.data.transactions.map(
          (entry: { description: string }) => entry.description,
        ),
      ).toEqual(['New salary', 'Old salary']);
      expect(
        response.body.data.transactions.every(
          (entry: { type: string }) => entry.type === 'INCOME',
        ),
      ).toBe(true);
    });

    it('filters recent transactions to expenses when type=EXPENSE', async () => {
      await seedTransaction({
        description: 'Rent expense',
        amount: '500.00',
        type: 'EXPENSE',
        transactionDate: '2024-08-01',
      });
      await seedTransaction({
        description: 'Salary income',
        amount: '3000.00',
        type: 'INCOME',
        transactionDate: '2024-08-02',
      });
      await seedTransaction({
        description: 'Coffee expense',
        amount: '4.50',
        type: 'EXPENSE',
        transactionDate: '2024-08-03',
      });

      const response = await getRecentTransactions(
        cookieA,
        '?type=EXPENSE',
      ).expect(200);

      expect(response.body.data.transactions).toHaveLength(2);
      expect(
        response.body.data.transactions.map(
          (entry: { description: string }) => entry.description,
        ),
      ).toEqual(['Coffee expense', 'Rent expense']);
      expect(
        response.body.data.transactions.map(
          (entry: { amount: string }) => entry.amount,
        ),
      ).toEqual(['4.50', '500.00']);
      expect(
        response.body.data.transactions.every(
          (entry: { type: string }) => entry.type === 'EXPENSE',
        ),
      ).toBe(true);
    });

    it("does not include another user's transactions and rejects client-supplied userId query values", async () => {
      await seedTransaction({
        description: 'Owner recent transaction',
        amount: '30.00',
        type: 'EXPENSE',
        transactionDate: '2024-09-01',
      });
      await seedTransaction({
        userId: userB.id,
        description: 'Other user recent transaction',
        amount: '999.00',
        type: 'EXPENSE',
        transactionDate: '2024-09-02',
      });

      const ownerResponse = await request(app.getHttpServer())
        .get('/api/v1/dashboard/recent')
        .set('Cookie', cookieA)
        .send({ userId: userB.id })
        .expect(200);
      expect(ownerResponse.body.data.transactions).toHaveLength(1);
      expect(ownerResponse.body.data.transactions[0]).toMatchObject({
        description: 'Owner recent transaction',
        amount: '30.00',
      });

      const rejectedUserId = await getRecentTransactions(
        cookieA,
        `?userId=${userB.id}`,
      ).expect(400);
      expect(rejectedUserId.body).toMatchObject({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          expect.objectContaining({ field: 'userId' }),
        ]),
      });

      const otherResponse = await getRecentTransactions(cookieB).expect(200);
      expect(otherResponse.body.data.transactions).toHaveLength(1);
      expect(otherResponse.body.data.transactions[0]).toMatchObject({
        description: 'Other user recent transaction',
        amount: '999.00',
      });
    });

    it('serializes uncategorized transactions with null category information', async () => {
      const food = await seedCategory({ name: 'Food' });
      await seedTransaction({
        description: 'Categorized lunch',
        amount: '25.50',
        type: 'EXPENSE',
        transactionDate: '2024-10-01',
        categoryId: food.id,
      });
      await seedTransaction({
        description: 'Uncategorized expense',
        amount: '10.00',
        type: 'EXPENSE',
        transactionDate: '2024-10-02',
      });

      const response = await getRecentTransactions(cookieA).expect(200);
      const transactions = response.body.data.transactions as Array<
        Record<string, unknown>
      >;

      expect(transactions).toHaveLength(2);
      expect(transactions[0]).toMatchObject({
        description: 'Uncategorized expense',
        amount: '10.00',
        categoryId: null,
        category: null,
      });
      expect(transactions[1]).toMatchObject({
        description: 'Categorized lunch',
        amount: '25.50',
        categoryId: food.id,
        category: { id: food.id, name: 'Food', type: 'EXPENSE' },
      });
    });

    it('serializes monetary amounts as exact two-decimal strings', async () => {
      await seedTransaction({
        description: 'Small amount',
        amount: '0.10',
        type: 'EXPENSE',
        transactionDate: '2024-11-01',
      });
      await seedTransaction({
        description: 'Whole amount',
        amount: '25.5',
        type: 'EXPENSE',
        transactionDate: '2024-11-02',
      });
      await seedTransaction({
        description: 'Large amount',
        amount: '9999999999.99',
        type: 'EXPENSE',
        transactionDate: '2024-11-03',
      });

      const response = await getRecentTransactions(cookieA, '?limit=3').expect(
        200,
      );
      const transactions = response.body.data.transactions as Array<{
        description: string;
        amount: string;
      }>;

      expect(transactions.map((entry) => entry.amount)).toEqual([
        '9999999999.99',
        '25.50',
        '0.10',
      ]);
      for (const entry of transactions) {
        expect(typeof entry.amount).toBe('string');
      }
    });

    it('validates limit and type query parameters', async () => {
      const invalidQueries = [
        { query: '?limit=0', field: 'limit' },
        { query: '?limit=21', field: 'limit' },
        { query: '?limit=abc', field: 'limit' },
        { query: '?limit=2.5', field: 'limit' },
        { query: '?type=TRANSFER', field: 'type' },
        { query: '?type=income', field: 'type' },
      ];

      for (const { query, field } of invalidQueries) {
        const response = await getRecentTransactions(cookieA, query).expect(
          400,
        );
        expect(response.body).toMatchObject({
          success: false,
          message: 'Validation failed',
          errors: expect.arrayContaining([expect.objectContaining({ field })]),
        });
      }

      const exceededLimit = await getRecentTransactions(
        cookieA,
        '?limit=21',
      ).expect(400);
      expect(exceededLimit.body.errors).toEqual(
        expect.arrayContaining([
          { field: 'limit', message: 'Limit must not exceed 20' },
        ]),
      );

      const invalidType = await getRecentTransactions(
        cookieA,
        '?type=TRANSFER',
      ).expect(400);
      expect(invalidType.body.errors).toEqual(
        expect.arrayContaining([
          {
            field: 'type',
            message: 'Type must be one of: INCOME, EXPENSE',
          },
        ]),
      );
    });
  });
});
