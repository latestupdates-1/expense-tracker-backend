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
import { ReportExportLimiter } from './../src/reports/report-export-limiter.js';

const TEST_EMAIL_DOMAIN = '@reports-e2e.example';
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

const binaryParser = (
  res: NodeJS.ReadableStream,
  callback: (error: Error | null, body?: Buffer) => void,
): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | string) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (error) => callback(error));
};

interface Fixture {
  salaryCategoryId: string;
  foodCategoryId: string;
  transportCategoryId: string;
}

describe('Reports export (e2e)', () => {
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

  const deleteTestData = async (): Promise<void> => {
    await prisma.transaction.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.category.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
  };

  const resetUserData = async (): Promise<void> => {
    await prisma.transaction.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.category.deleteMany({
      where: { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
    });
  };

  const seedTransaction = async (input: {
    userId?: string;
    description: string;
    amount: string;
    type: 'INCOME' | 'EXPENSE';
    transactionDate: string;
    categoryId?: string | null;
    createdAt?: string;
  }): Promise<void> => {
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

  const seedFixture = async (): Promise<Fixture> => {
    const [salary, food, transport] = await Promise.all([
      prisma.category.create({
        data: { userId: userA.id, name: 'Salary', type: 'INCOME' },
        select: { id: true },
      }),
      prisma.category.create({
        data: { userId: userA.id, name: 'Food', type: 'EXPENSE' },
        select: { id: true },
      }),
      prisma.category.create({
        data: { userId: userA.id, name: 'Transport', type: 'EXPENSE' },
        select: { id: true },
      }),
    ]);

    const otherCategory = await prisma.category.create({
      data: { userId: userB.id, name: 'Other Food', type: 'EXPENSE' },
      select: { id: true },
    });

    await seedTransaction({
      description: 'Salary',
      amount: '1000.00',
      type: 'INCOME',
      transactionDate: '2024-02-01',
      categoryId: salary.id,
    });
    await seedTransaction({
      description: 'Groceries',
      amount: '25.50',
      type: 'EXPENSE',
      transactionDate: '2024-02-05',
      categoryId: food.id,
    });
    await seedTransaction({
      description: '=SUM(A1,A2) "quoted"',
      amount: '10.00',
      type: 'EXPENSE',
      transactionDate: '2024-02-10',
      categoryId: food.id,
    });
    await seedTransaction({
      description: 'Second same day',
      amount: '1.00',
      type: 'EXPENSE',
      transactionDate: '2024-02-12',
      categoryId: food.id,
      createdAt: '2024-02-12T10:00:00.000Z',
    });
    await seedTransaction({
      description: 'First same day',
      amount: '2.00',
      type: 'EXPENSE',
      transactionDate: '2024-02-12',
      categoryId: food.id,
      createdAt: '2024-02-12T09:00:00.000Z',
    });
    await seedTransaction({
      description: 'Penny',
      amount: '0.01',
      type: 'EXPENSE',
      transactionDate: '2024-02-15',
      categoryId: null,
    });
    await seedTransaction({
      description: 'Bus',
      amount: '7.00',
      type: 'EXPENSE',
      transactionDate: '2024-02-20',
      categoryId: transport.id,
    });
    await seedTransaction({
      description: 'Leap day',
      amount: '4.49',
      type: 'EXPENSE',
      transactionDate: '2024-02-29',
      categoryId: food.id,
    });
    // Another user's data must never appear in user A's exports or counts.
    await seedTransaction({
      userId: userB.id,
      description: 'Other user secret',
      amount: '999.99',
      type: 'EXPENSE',
      transactionDate: '2024-02-06',
      categoryId: otherCategory.id,
    });
    // Outside February but inside 2024.
    await seedTransaction({
      description: 'January expense',
      amount: '20.00',
      type: 'EXPENSE',
      transactionDate: '2024-01-15',
      categoryId: food.id,
    });
    await seedTransaction({
      description: 'March salary',
      amount: '300.00',
      type: 'INCOME',
      transactionDate: '2024-03-01',
      categoryId: salary.id,
    });

    return {
      salaryCategoryId: salary.id,
      foodCategoryId: food.id,
      transportCategoryId: transport.id,
    };
  };

  const rawExport = (
    query: string,
    cookie?: string,
    extraHeaders: Record<string, string> = {},
  ) => {
    const req = request(app.getHttpServer())
      .get(`/api/v1/reports/export?${query}`)
      .buffer(true)
      .parse(binaryParser);
    if (cookie) {
      req.set('Cookie', cookie);
    }
    for (const [name, value] of Object.entries(extraHeaders)) {
      req.set(name, value);
    }
    return req;
  };

  const bodyText = (response: request.Response): string =>
    (response.body as Buffer).toString('utf8');

  const expectError = async (
    query: string,
    status: number,
    options: { cookie?: string; code?: string; field?: string } = {},
  ) => {
    const response = await rawExport(query, options.cookie);
    expect(response.status).toBe(status);
    const body = JSON.parse(bodyText(response)) as {
      success: boolean;
      message: string;
      code?: string;
      errors?: Array<{ field: string; message: string }>;
    };
    expect(body.success).toBe(false);
    if (options.code) {
      expect(body.code).toBe(options.code);
    }
    if (options.field) {
      expect(body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: options.field }),
        ]),
      );
    }
    return body;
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
        name: 'Reports Owner',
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
    await resetUserData();
  });

  afterAll(async () => {
    await deleteTestData();
    vi.unstubAllEnvs();
    await app.close();
  });

  it('requires authentication', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=monthly&year=2024&month=2&format=csv')
      .expect(401);

    expect(response.body).toEqual({
      success: false,
      message: 'Authentication required',
    });
  });

  it('validates parameters, combinations and future periods', async () => {
    await expectError('type=monthly&year=2024&month=2&format=csv&foo=bar', 400, {
      cookie: cookieA,
      field: 'foo',
    });
    await expectError('type=monthly&year=2024&format=csv', 400, {
      cookie: cookieA,
      field: 'month',
    });
    await expectError(
      'type=yearly&year=2024&month=2&format=csv',
      400,
      { cookie: cookieA, field: 'month' },
    );
    await expectError(
      'type=monthly&year=2100&month=1&format=csv',
      400,
      { cookie: cookieA, field: 'year' },
    );
    await expectError(
      'type=monthly&year=2024&month=13&format=csv',
      400,
      { cookie: cookieA, field: 'month' },
    );
    await expectError(
      'type=monthly&year=2024&month=2&format=csv&currency=usd',
      400,
      { cookie: cookieA, field: 'currency' },
    );
    await expectError(
      'type=monthly&year=2024&month=2&format=csv&tz=Not%2FAZone',
      400,
      { cookie: cookieA, field: 'tz' },
    );
    await expectError(
      'type=monthly&year=2024&month=2&format=csv&kind=summary',
      400,
      { cookie: cookieA, field: 'kind' },
    );
    await expectError(
      'type=monthly&year=2024&month=2&format=csv&includeTransactions=true',
      400,
      { cookie: cookieA, field: 'includeTransactions' },
    );
    await expectError(
      'type=monthly&year=2024&month=2&format=pdf&kind=transactions',
      400,
      { cookie: cookieA, field: 'kind' },
    );

    const currentYear = new Date().getUTCFullYear();
    await expectError(
      `type=monthly&year=${currentYear + 1}&month=1&format=csv`,
      400,
      { cookie: cookieA, field: 'year' },
    );
  });

  it('returns 422 NO_DATA when the period has no transactions', async () => {
    const body = await expectError(
      'type=yearly&year=2020&format=csv',
      422,
      { cookie: cookieA, code: 'NO_DATA' },
    );

    expect(body.message).toBe('No transactions in this period.');
  });

  it('streams a monthly transactions CSV with exact headers, encoding, quoting, signs and ordering', async () => {
    await seedFixture();

    const response = await rawExport(
      'type=monthly&year=2024&month=2&format=csv',
      cookieA,
      { Origin: 'http://localhost:5173' },
    ).expect(200);

    expect(response.headers['content-type']).toMatch(/^text\/csv/);
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-transactions-2024-02.csv"',
    );
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(
      String(response.headers['access-control-expose-headers']).toLowerCase(),
    ).toContain('content-disposition');

    const text = bodyText(response);
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain('\r\n');
    expect(text).not.toMatch(/[^\r]\n/);

    const expected =
      '\uFEFFDate,Description,Type,Category,Amount,Currency\r\n' +
      '2024-02-01,Salary,Income,Salary,1000.00,USD\r\n' +
      '2024-02-05,Groceries,Expense,Food,-25.50,USD\r\n' +
      `2024-02-10,"'=SUM(A1,A2) ""quoted""",Expense,Food,-10.00,USD\r\n` +
      '2024-02-12,First same day,Expense,Food,-2.00,USD\r\n' +
      '2024-02-12,Second same day,Expense,Food,-1.00,USD\r\n' +
      '2024-02-15,Penny,Expense,Uncategorized,-0.01,USD\r\n' +
      '2024-02-20,Bus,Expense,Transport,-7.00,USD\r\n' +
      '2024-02-29,Leap day,Expense,Food,-4.49,USD\r\n';
    expect(text).toBe(expected);
    expect(text).not.toContain('Other user secret');
    expect(text).not.toContain('January expense');
    expect(text).not.toContain('March salary');
  });

  it('uses yearly transaction filenames and includes the full year for the authenticated user only', async () => {
    await seedFixture();

    const response = await rawExport(
      'type=yearly&year=2024&format=csv',
      cookieA,
    ).expect(200);

    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-transactions-2024.csv"',
    );
    const text = bodyText(response);
    expect(text).toContain('2024-01-15,January expense,Expense,Food,-20.00,USD');
    expect(text).toContain('2024-03-01,March salary,Income,Salary,300.00,USD');
    expect(text).not.toContain('Other user secret');
    expect(text).not.toContain('2023-');
    expect(text).not.toContain('2025-');
  });

  it('renders a yearly summary CSV and matches the dashboard monthly aggregation', async () => {
    await seedFixture();

    const response = await rawExport(
      'type=yearly&year=2024&format=csv&kind=summary',
      cookieA,
    ).expect(200);

    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-summary-2024.csv"',
    );

    const lines = bodyText(response).trimEnd().split('\r\n');
    expect(lines[0]).toBe('\uFEFFMonth,Income,Expenses,Net');
    expect(lines).toHaveLength(14);
    expect(lines[1]).toBe('2024-01,0.00,20.00,-20.00');
    expect(lines[2]).toBe('2024-02,1000.00,50.00,950.00');
    expect(lines[3]).toBe('2024-03,300.00,0.00,300.00');
    expect(lines[13]).toBe('Total,1300.00,70.00,1230.00');

    const dashboard = await request(app.getHttpServer())
      .get('/api/v1/dashboard/monthly?year=2024&months=12')
      .set('Cookie', cookieA)
      .expect(200);
    const february = dashboard.body.data.months[1] as {
      totalIncome: string;
      totalExpenses: string;
      balance: string;
    };
    expect(february).toMatchObject({
      totalIncome: '1000.00',
      totalExpenses: '50.00',
      balance: '950.00',
    });
  });

  it('renders a categories CSV matching dashboard category spending', async () => {
    await seedFixture();

    const response = await rawExport(
      'type=monthly&year=2024&month=2&format=csv&kind=categories',
      cookieA,
    ).expect(200);

    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-categories-2024-02.csv"',
    );
    expect(bodyText(response)).toBe(
      '\uFEFFCategory,Amount,Share\r\n' +
        'Food,42.99,86.0%\r\n' +
        'Transport,7.00,14.0%\r\n' +
        'Uncategorized,0.01,<0.1%\r\n' +
        'Total,50.00,\r\n',
    );

    const dashboard = await request(app.getHttpServer())
      .get(
        '/api/v1/dashboard/categories?startDate=2024-02-01&endDate=2024-02-29',
      )
      .set('Cookie', cookieA)
      .expect(200);
    const categories = dashboard.body.data.categories as Array<{
      categoryName: string;
      totalAmount: string;
    }>;
    expect(categories.map((row) => [row.categoryName, row.totalAmount])).toEqual(
      [
        ['Food', '42.99'],
        ['Transport', '7.00'],
        ['Uncategorized', '0.01'],
      ],
    );
    expect(dashboard.body.data.totalExpenses).toBe('50.00');

    const yearly = await rawExport(
      'type=yearly&year=2024&format=csv&kind=categories',
      cookieA,
    ).expect(200);
    expect(yearly.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-categories-2024.csv"',
    );
  });

  it('streams PDF reports with monthly and yearly filenames', async () => {
    await seedFixture();

    const monthly = await rawExport(
      'type=monthly&year=2024&month=2&format=pdf',
      cookieA,
    ).expect(200);
    expect(monthly.headers['content-type']).toBe('application/pdf');
    expect(monthly.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-report-2024-02.pdf"',
    );
    expect(monthly.headers['cache-control']).toBe('no-store');
    expect(monthly.headers['x-content-type-options']).toBe('nosniff');
    const monthlyBuffer = monthly.body as Buffer;
    expect(monthlyBuffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(monthlyBuffer.length).toBeGreaterThan(1000);

    const yearly = await rawExport(
      'type=yearly&year=2024&format=pdf&includeTransactions=false',
      cookieA,
    ).expect(200);
    expect(yearly.headers['content-type']).toBe('application/pdf');
    expect(yearly.headers['content-disposition']).toBe(
      'attachment; filename="my-finance-report-2024.pdf"',
    );
    expect((yearly.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('supports partial current periods while rejecting future periods', async () => {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const today = now.toISOString().slice(0, 10);

    await seedTransaction({
      description: 'Today income',
      amount: '123.45',
      type: 'INCOME',
      transactionDate: today,
    });

    const response = await rawExport(
      `type=monthly&year=${year}&month=${month}&format=csv&tz=UTC`,
      cookieA,
    ).expect(200);
    expect(bodyText(response)).toContain(
      `${today},Today income,Income,Uncategorized,123.45,USD`,
    );

    const summary = await rawExport(
      `type=yearly&year=${year}&format=csv&kind=summary`,
      cookieA,
    ).expect(200);
    const summaryText = bodyText(summary);
    expect(summaryText).toContain(
      `${year}-${String(month).padStart(2, '0')},123.45,0.00,123.45`,
    );
    expect(summaryText).toContain('Total,123.45,0.00,123.45');

    await expectError(
      `type=monthly&year=${year + 1}&month=1&format=csv`,
      400,
      { cookie: cookieA, field: 'year' },
    );
  });

  it('returns 429 TOO_MANY_CONCURRENT_EXPORTS when the per-user export limit is full', async () => {
    await seedFixture();
    const limiter = app.get(ReportExportLimiter);
    const releaseOne = limiter.acquire(userA.id);
    const releaseTwo = limiter.acquire(userA.id);

    try {
      const body = await expectError(
        'type=monthly&year=2024&month=2&format=csv',
        429,
        { cookie: cookieA, code: 'TOO_MANY_CONCURRENT_EXPORTS' },
      );
      expect(body.message).toContain('concurrent exports');
    } finally {
      releaseOne?.();
      releaseTwo?.();
    }

    // A different user is unaffected.
    await rawExport('type=monthly&year=2024&month=2&format=csv', cookieB).expect(
      200,
    );
  });

  it('enforces PDF and CSV transaction row caps while leaving aggregate exports uncapped', async () => {
    await seedFixture();
    // Add enough February rows to exceed a small configured cap of 5.
    for (let index = 0; index < 6; index += 1) {
      await seedTransaction({
        description: `Extra ${index}`,
        amount: '1.00',
        type: 'EXPENSE',
        transactionDate: '2024-02-21',
      });
    }

    const previousPdf = process.env.REPORT_PDF_MAX_TRANSACTIONS;
    const previousCsv = process.env.REPORT_CSV_MAX_TRANSACTIONS;
    process.env.REPORT_PDF_MAX_TRANSACTIONS = '5';
    process.env.REPORT_CSV_MAX_TRANSACTIONS = '5';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const cappedApp = moduleFixture.createNestApplication();
    configureApp(cappedApp, cappedApp.get(ConfigService));
    await cappedApp.init();

    try {
      const cappedServer = cappedApp.getHttpServer();
      const withCookie = (query: string) =>
        request(cappedServer)
          .get(`/api/v1/reports/export?${query}`)
          .set('Cookie', cookieA)
          .buffer(true)
          .parse(binaryParser);

      const pdf = await withCookie(
        'type=monthly&year=2024&month=2&format=pdf',
      );
      expect(pdf.status).toBe(422);
      const pdfBody = JSON.parse((pdf.body as Buffer).toString('utf8')) as {
        code: string;
        message: string;
        errors: Array<{ field: string }>;
      };
      expect(pdfBody.code).toBe('TOO_MANY_TRANSACTIONS');
      expect(pdfBody.message).toContain('limit: 5');
      expect(pdfBody.message).toMatch(/Narrow|disable|CSV/);
      expect(pdfBody.errors).toEqual([
        expect.objectContaining({ field: 'limit' }),
      ]);

      const csv = await withCookie(
        'type=monthly&year=2024&month=2&format=csv',
      );
      expect(csv.status).toBe(422);
      expect(JSON.parse((csv.body as Buffer).toString('utf8')).code).toBe(
        'TOO_MANY_TRANSACTIONS',
      );

      // PDF without transactions and aggregate CSV exports are not capped.
      await withCookie(
        'type=monthly&year=2024&month=2&format=pdf&includeTransactions=false',
      ).expect(200);
      await withCookie(
        'type=yearly&year=2024&format=csv&kind=summary',
      ).expect(200);
      await withCookie(
        'type=monthly&year=2024&month=2&format=csv&kind=categories',
      ).expect(200);

      // User B has only one transaction in the period, below the cap.
      await request(cappedServer)
        .get('/api/v1/reports/export?type=monthly&year=2024&month=2&format=csv')
        .set('Cookie', cookieB)
        .expect(200);

      // The cap counts the user's rows, not another user's.
      await prisma.transaction.deleteMany({
        where: { userId: userB.id },
      });
      const otherOnly = await request(cappedServer)
        .get('/api/v1/reports/export?type=monthly&year=2024&month=2&format=csv')
        .set('Cookie', cookieB);
      expect(otherOnly.status).toBe(422);
      expect(otherOnly.body.code).toBe('NO_DATA');
    } finally {
      if (previousPdf === undefined) {
        delete process.env.REPORT_PDF_MAX_TRANSACTIONS;
      } else {
        process.env.REPORT_PDF_MAX_TRANSACTIONS = previousPdf;
      }
      if (previousCsv === undefined) {
        delete process.env.REPORT_CSV_MAX_TRANSACTIONS;
      } else {
        process.env.REPORT_CSV_MAX_TRANSACTIONS = previousCsv;
      }
      await cappedApp.close();
    }
  });
});
