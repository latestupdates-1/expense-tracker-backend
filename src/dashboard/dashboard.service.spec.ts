import { Prisma, TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TRANSACTION_SELECT } from '../transactions/transactions.service.js';
import { DashboardService, getUtcMonthRange } from './dashboard.service.js';

describe('DashboardService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';

  const group = (type: TransactionType, amount: string | null) => ({
    type,
    _sum: { amount: amount === null ? null : new Prisma.Decimal(amount) },
  });

  interface PrismaMock {
    transaction: {
      groupBy: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
    $queryRaw: ReturnType<typeof vi.fn>;
  }

  let prisma: PrismaMock;
  let service: DashboardService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));

    prisma = {
      transaction: { groupBy: vi.fn(), findMany: vi.fn() },
      $transaction: vi.fn(),
      $queryRaw: vi.fn(),
    };
    prisma.$transaction.mockImplementation((operations: Promise<unknown>[]) =>
      Promise.all(operations),
    );
    service = new DashboardService(prisma as unknown as PrismaService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('getUtcMonthRange', () => {
    it('returns the current calendar month as a half-open UTC range', () => {
      expect(getUtcMonthRange(new Date('2026-12-17T12:00:00.000Z'))).toEqual({
        start: new Date('2026-12-01T00:00:00.000Z'),
        end: new Date('2027-01-01T00:00:00.000Z'),
      });
    });

    it('uses UTC month boundaries across local year boundaries', () => {
      // 23:30 UTC on Dec 31 is already January 1 in UTC+2 local time, but the
      // dashboard calendar month must stay December in UTC.
      expect(getUtcMonthRange(new Date('2026-12-31T23:30:00.000Z'))).toEqual({
        start: new Date('2026-12-01T00:00:00.000Z'),
        end: new Date('2027-01-01T00:00:00.000Z'),
      });

      expect(getUtcMonthRange(new Date('2027-01-01T00:30:00.000Z'))).toEqual({
        start: new Date('2027-01-01T00:00:00.000Z'),
        end: new Date('2027-02-01T00:00:00.000Z'),
      });
    });
  });

  describe('getSummary', () => {
    it('returns zero totals scoped to the user when there are no transactions', async () => {
      prisma.transaction.groupBy.mockResolvedValue([]);

      const result = await service.getSummary(userId);

      expect(prisma.transaction.groupBy).toHaveBeenNthCalledWith(1, {
        by: ['type'],
        where: { userId },
        _sum: { amount: true },
      });
      expect(prisma.transaction.groupBy).toHaveBeenNthCalledWith(2, {
        by: ['type'],
        where: {
          userId,
          transactionDate: {
            gte: new Date('2026-12-01T00:00:00.000Z'),
            lt: new Date('2027-01-01T00:00:00.000Z'),
          },
        },
        _sum: { amount: true },
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        totalIncome: '0.00',
        totalExpenses: '0.00',
        balance: '0.00',
        monthlyIncome: '0.00',
        monthlyExpenses: '0.00',
        monthlyBalance: '0.00',
      });
    });

    it('treats null aggregate sums as zero', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce([
          group(TransactionType.INCOME, null),
          group(TransactionType.EXPENSE, null),
        ])
        .mockResolvedValueOnce([]);

      await expect(service.getSummary(userId)).resolves.toEqual({
        totalIncome: '0.00',
        totalExpenses: '0.00',
        balance: '0.00',
        monthlyIncome: '0.00',
        monthlyExpenses: '0.00',
        monthlyBalance: '0.00',
      });
    });

    it('returns income-only totals', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce([group(TransactionType.INCOME, '2500')])
        .mockResolvedValueOnce([group(TransactionType.INCOME, '2500')]);

      await expect(service.getSummary(userId)).resolves.toEqual({
        totalIncome: '2500.00',
        totalExpenses: '0.00',
        balance: '2500.00',
        monthlyIncome: '2500.00',
        monthlyExpenses: '0.00',
        monthlyBalance: '2500.00',
      });
    });

    it('returns expense-only totals with a negative balance', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce([group(TransactionType.EXPENSE, '25.5')])
        .mockResolvedValueOnce([group(TransactionType.EXPENSE, '25.5')]);

      await expect(service.getSummary(userId)).resolves.toEqual({
        totalIncome: '0.00',
        totalExpenses: '25.50',
        balance: '-25.50',
        monthlyIncome: '0.00',
        monthlyExpenses: '25.50',
        monthlyBalance: '-25.50',
      });
    });

    it('returns the six metrics using all-time and current-month decimal aggregates', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce([
          group(TransactionType.INCOME, '3000'),
          group(TransactionType.EXPENSE, '125.5'),
        ])
        .mockResolvedValueOnce([
          group(TransactionType.INCOME, '2500'),
          group(TransactionType.EXPENSE, '25.5'),
        ]);

      await expect(service.getSummary(userId)).resolves.toEqual({
        totalIncome: '3000.00',
        totalExpenses: '125.50',
        balance: '2874.50',
        monthlyIncome: '2500.00',
        monthlyExpenses: '25.50',
        monthlyBalance: '2474.50',
      });
    });

    it('performs decimal arithmetic without floating-point precision loss', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce([
          group(TransactionType.INCOME, '10000000000.30'),
          group(TransactionType.EXPENSE, '10.38'),
        ])
        .mockResolvedValueOnce([
          group(TransactionType.INCOME, '0.30'),
          group(TransactionType.EXPENSE, '10.08'),
        ]);

      const result = await service.getSummary(userId);

      expect(result).toEqual({
        totalIncome: '10000000000.30',
        totalExpenses: '10.38',
        balance: '9999999989.92',
        monthlyIncome: '0.30',
        monthlyExpenses: '10.08',
        monthlyBalance: '-9.78',
      });
      for (const value of Object.values(result)) {
        expect(typeof value).toBe('string');
      }
    });

    it('uses January to February UTC boundaries at the start of a year', async () => {
      vi.setSystemTime(new Date('2027-01-31T23:59:59.000Z'));
      prisma.transaction.groupBy.mockResolvedValue([]);

      await service.getSummary(userId);

      expect(prisma.transaction.groupBy).toHaveBeenNthCalledWith(2, {
        by: ['type'],
        where: {
          userId,
          transactionDate: {
            gte: new Date('2027-01-01T00:00:00.000Z'),
            lt: new Date('2027-02-01T00:00:00.000Z'),
          },
        },
        _sum: { amount: true },
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('aggregation failed');
      prisma.$transaction.mockRejectedValue(error);

      await expect(service.getSummary(userId)).rejects.toBe(error);
    });
  });

  describe('getMonthlyReport', () => {
    const monthlyRow = (
      month: number,
      type: TransactionType,
      total: string,
    ) => ({ month, type, total });

    it('defaults to the current UTC year and all 12 months with zero totals', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      const result = await service.getMonthlyReport(userId);

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([
        userId,
        '2026-01-01',
        '2027-01-01',
      ]);
      expect(result.months).toHaveLength(12);
      expect(result.months).toEqual(
        Array.from({ length: 12 }, (_, index) => ({
          month: index + 1,
          year: 2026,
          totalIncome: '0.00',
          totalExpenses: '0.00',
          balance: '0.00',
        })),
      );
    });

    it('returns only the requested number of months for the selected year in chronological order', async () => {
      prisma.$queryRaw.mockResolvedValue([
        monthlyRow(1, TransactionType.INCOME, '150000.00'),
        monthlyRow(1, TransactionType.EXPENSE, '90000.00'),
        monthlyRow(3, TransactionType.EXPENSE, '10.50'),
      ]);

      const result = await service.getMonthlyReport(userId, {
        year: 2024,
        months: 4,
      });

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([
        userId,
        '2024-01-01',
        '2024-05-01',
      ]);
      expect(result.months).toEqual([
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
          totalExpenses: '10.50',
          balance: '-10.50',
        },
        {
          month: 4,
          year: 2024,
          totalIncome: '0.00',
          totalExpenses: '0.00',
          balance: '0.00',
        },
      ]);
    });

    it('returns income-only and expense-only months with zero totals on the opposite side', async () => {
      prisma.$queryRaw.mockResolvedValue([
        monthlyRow(1, TransactionType.INCOME, '2500.00'),
        monthlyRow(2, TransactionType.EXPENSE, '25.50'),
      ]);

      await expect(
        service.getMonthlyReport(userId, { year: 2026, months: 2 }),
      ).resolves.toEqual({
        months: [
          {
            month: 1,
            year: 2026,
            totalIncome: '2500.00',
            totalExpenses: '0.00',
            balance: '2500.00',
          },
          {
            month: 2,
            year: 2026,
            totalIncome: '0.00',
            totalExpenses: '25.50',
            balance: '-25.50',
          },
        ],
      });
    });

    it('falls back to zero for months missing from the grouped results and orders rows by month', async () => {
      prisma.$queryRaw.mockResolvedValue([
        monthlyRow(5, TransactionType.EXPENSE, '5.00'),
        monthlyRow(1, TransactionType.INCOME, '10.00'),
      ]);

      const result = await service.getMonthlyReport(userId, {
        year: 2026,
        months: 6,
      });

      expect(result.months.map((entry) => entry.month)).toEqual([
        1, 2, 3, 4, 5, 6,
      ]);
      expect(result.months[0].balance).toBe('10.00');
      expect(result.months[4].balance).toBe('-5.00');
      expect(result.months[5]).toEqual({
        month: 6,
        year: 2026,
        totalIncome: '0.00',
        totalExpenses: '0.00',
        balance: '0.00',
      });
    });

    it('uses decimal arithmetic without floating-point precision loss', async () => {
      prisma.$queryRaw.mockResolvedValue([
        monthlyRow(1, TransactionType.INCOME, '10000000000.30'),
        monthlyRow(1, TransactionType.EXPENSE, '10.38'),
        monthlyRow(2, TransactionType.INCOME, '0.30'),
        monthlyRow(2, TransactionType.EXPENSE, '10.08'),
      ]);

      const result = await service.getMonthlyReport(userId, {
        year: 2026,
        months: 2,
      });

      expect(result.months).toEqual([
        {
          month: 1,
          year: 2026,
          totalIncome: '10000000000.30',
          totalExpenses: '10.38',
          balance: '9999999989.92',
        },
        {
          month: 2,
          year: 2026,
          totalIncome: '0.30',
          totalExpenses: '10.08',
          balance: '-9.78',
        },
      ]);
      for (const entry of result.months) {
        expect(typeof entry.totalIncome).toBe('string');
        expect(typeof entry.totalExpenses).toBe('string');
        expect(typeof entry.balance).toBe('string');
      }
    });

    it('uses January to January UTC boundaries across a full calendar year', async () => {
      prisma.$queryRaw.mockResolvedValue([
        monthlyRow(1, TransactionType.EXPENSE, '1.00'),
        monthlyRow(12, TransactionType.INCOME, '100.00'),
      ]);

      const result = await service.getMonthlyReport(userId, { year: 2025 });

      expect(prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([
        userId,
        '2025-01-01',
        '2026-01-01',
      ]);
      expect(result.months).toHaveLength(12);
      expect(result.months[0]).toMatchObject({ month: 1, year: 2025 });
      expect(result.months[11]).toEqual({
        month: 12,
        year: 2025,
        totalIncome: '100.00',
        totalExpenses: '0.00',
        balance: '100.00',
      });
    });

    it('scopes the grouped query to the authenticated user', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.getMonthlyReport(userId, { year: 2026, months: 1 });

      const [strings, queryUserId] = prisma.$queryRaw.mock.calls[0] as [
        TemplateStringsArray,
        string,
      ];
      const sql = strings.join('?');
      expect(queryUserId).toBe(userId);
      expect(sql).toMatch(/WHERE "userId" = \?::uuid/);
      expect(sql).toMatch(/"transactionDate" >= \?::date/);
      expect(sql).toMatch(/"transactionDate" < \?::date/);
      expect(sql).toMatch(/GROUP BY 1, 2/);
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('monthly aggregation failed');
      prisma.$queryRaw.mockRejectedValue(error);

      await expect(
        service.getMonthlyReport(userId, { year: 2026, months: 3 }),
      ).rejects.toBe(error);
    });
  });

  describe('getCategorySpending', () => {
    const categoryRow = (
      categoryId: string | null,
      categoryName: string | null,
      totalAmount: string,
    ) => ({ categoryId, categoryName, totalAmount });

    const queryOf = (callIndex = 0): { sql: string; values: unknown[] } =>
      prisma.$queryRaw.mock.calls[callIndex][0] as {
        sql: string;
        values: unknown[];
      };

    it('returns zero totals and an empty breakdown when the user has no expenses', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await expect(service.getCategorySpending(userId)).resolves.toEqual({
        totalExpenses: '0.00',
        categories: [],
      });

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      const query = queryOf();
      expect(query.values).toEqual([userId]);
      expect(query.sql).toMatch(/FROM "transactions" t/);
      expect(query.sql).toMatch(/t\."userId" = \?/);
      expect(query.sql).toMatch(/t\."type" = 'EXPENSE'/);
      expect(query.sql).not.toMatch(/transactionDate/);
    });

    it('applies inclusive start and end date filters as query parameters', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.getCategorySpending(userId, {
        startDate: '2024-02-01',
        endDate: '2024-02-29',
      });

      const query = queryOf();
      expect(query.values).toEqual([userId, '2024-02-01', '2024-02-29']);
      expect(query.sql).toMatch(/t\."transactionDate" >= \?::date/);
      expect(query.sql).toMatch(/t\."transactionDate" <= \?::date/);
    });

    it('supports a lower bound only and an upper bound only', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.getCategorySpending(userId, {
        startDate: '2024-01-01',
      });
      let query = queryOf(0);
      expect(query.values).toEqual([userId, '2024-01-01']);
      expect(query.sql).toMatch(/t\."transactionDate" >= \?::date/);
      expect(query.sql).not.toMatch(/t\."transactionDate" <=/);

      await service.getCategorySpending(userId, { endDate: '2024-12-31' });
      query = queryOf(1);
      expect(query.values).toEqual([userId, '2024-12-31']);
      expect(query.sql).not.toMatch(/t\."transactionDate" >=/);
      expect(query.sql).toMatch(/t\."transactionDate" <= \?::date/);
    });

    it('returns a category breakdown with totals and percentage shares', async () => {
      prisma.$queryRaw.mockResolvedValue([
        categoryRow('cat-rent', 'Rent', '200.00'),
        categoryRow('cat-food', 'Food', '120.00'),
        categoryRow(null, null, '80.00'),
      ]);

      await expect(service.getCategorySpending(userId)).resolves.toEqual({
        totalExpenses: '400.00',
        categories: [
          {
            categoryId: 'cat-rent',
            categoryName: 'Rent',
            totalAmount: '200.00',
            percentage: '50.00',
          },
          {
            categoryId: 'cat-food',
            categoryName: 'Food',
            totalAmount: '120.00',
            percentage: '30.00',
          },
          {
            categoryId: null,
            categoryName: 'Uncategorized',
            totalAmount: '80.00',
            percentage: '20.00',
          },
        ],
      });
    });

    it('labels uncategorized rows and sorts results in the database', async () => {
      prisma.$queryRaw.mockResolvedValue([
        categoryRow('cat-food', null, '10.00'),
      ]);

      const result = await service.getCategorySpending(userId);

      expect(result.categories).toEqual([
        {
          categoryId: 'cat-food',
          categoryName: 'Uncategorized',
          totalAmount: '10.00',
          percentage: '100.00',
        },
      ]);
      const query = queryOf();
      expect(query.sql).toMatch(
        /ORDER BY SUM\(t\."amount"\) DESC, c\."name" ASC NULLS LAST, t\."categoryId" ASC NULLS LAST/,
      );
      expect(query.sql).toMatch(/LEFT JOIN "categories" c/);
    });

    it('uses decimal arithmetic for totals and percentage shares', async () => {
      prisma.$queryRaw.mockResolvedValue([
        categoryRow('cat-food', 'Food', '0.30'),
        categoryRow('cat-transport', 'Transport', '0.03'),
      ]);

      const result = await service.getCategorySpending(userId);

      expect(result).toEqual({
        totalExpenses: '0.33',
        categories: [
          {
            categoryId: 'cat-food',
            categoryName: 'Food',
            totalAmount: '0.30',
            percentage: '90.91',
          },
          {
            categoryId: 'cat-transport',
            categoryName: 'Transport',
            totalAmount: '0.03',
            percentage: '9.09',
          },
        ],
      });
      for (const category of result.categories) {
        expect(typeof category.totalAmount).toBe('string');
        expect(typeof category.percentage).toBe('string');
      }
    });

    it('returns zero percentages when the aggregate total is zero', async () => {
      prisma.$queryRaw.mockResolvedValue([
        categoryRow('cat-zero', 'Zero', '0.00'),
      ]);

      await expect(service.getCategorySpending(userId)).resolves.toEqual({
        totalExpenses: '0.00',
        categories: [
          {
            categoryId: 'cat-zero',
            categoryName: 'Zero',
            totalAmount: '0.00',
            percentage: '0.00',
          },
        ],
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('category aggregation failed');
      prisma.$queryRaw.mockRejectedValue(error);

      await expect(service.getCategorySpending(userId)).rejects.toBe(error);
    });
  });

  describe('getRecentTransactions', () => {
    const categoryId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
    const category = {
      id: categoryId,
      name: 'Food',
      type: TransactionType.EXPENSE,
    };
    const transactionId = '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d';
    const createdAt = new Date('2026-12-17T12:00:00.000Z');
    const updatedAt = new Date('2026-12-17T12:30:00.000Z');
    const storedRecord = {
      id: transactionId,
      description: 'Lunch with the team',
      amount: new Prisma.Decimal('25.5'),
      type: TransactionType.EXPENSE,
      transactionDate: new Date('2026-12-17T00:00:00.000Z'),
      categoryId,
      category,
      createdAt,
      updatedAt,
    };

    it('returns an empty list with default limit and canonical ordering scoped to the user', async () => {
      prisma.transaction.findMany.mockResolvedValue([]);

      await expect(service.getRecentTransactions(userId)).resolves.toEqual({
        transactions: [],
      });

      expect(prisma.transaction.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: { userId },
        orderBy: [
          { transactionDate: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        take: 5,
        select: TRANSACTION_SELECT,
      });
    });

    it('applies the requested limit and type filter', async () => {
      prisma.transaction.findMany.mockResolvedValue([]);

      await service.getRecentTransactions(userId, {
        limit: 10,
        type: TransactionType.INCOME,
      });

      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: { userId, type: TransactionType.INCOME },
        orderBy: [
          { transactionDate: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        take: 10,
        select: TRANSACTION_SELECT,
      });
    });

    it('serializes amounts, dates and category information using the transaction schema', async () => {
      const uncategorizedRecord = {
        ...storedRecord,
        id: '9c3e5d7f-2a4b-4c6d-8e9f-3b5d7f9a1c2e',
        description: 'Freelance payment',
        amount: new Prisma.Decimal('500'),
        type: TransactionType.INCOME,
        transactionDate: new Date('2026-12-16T00:00:00.000Z'),
        categoryId: null,
        category: null,
      };
      prisma.transaction.findMany.mockResolvedValue([
        storedRecord,
        uncategorizedRecord,
      ]);

      await expect(service.getRecentTransactions(userId)).resolves.toEqual({
        transactions: [
          {
            id: transactionId,
            description: 'Lunch with the team',
            amount: '25.50',
            type: TransactionType.EXPENSE,
            transactionDate: '2026-12-17',
            categoryId,
            category,
            createdAt,
            updatedAt,
          },
          {
            id: '9c3e5d7f-2a4b-4c6d-8e9f-3b5d7f9a1c2e',
            description: 'Freelance payment',
            amount: '500.00',
            type: TransactionType.INCOME,
            transactionDate: '2026-12-16',
            categoryId: null,
            category: null,
            createdAt,
            updatedAt,
          },
        ],
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('recent transactions failed');
      prisma.transaction.findMany.mockRejectedValue(error);

      await expect(service.getRecentTransactions(userId)).rejects.toBe(error);
    });
  });
});
