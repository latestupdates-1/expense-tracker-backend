import { Prisma, TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const UNCATEGORIZED_CATEGORY_NAME = 'Uncategorized';

interface MonthlyAggregateRow {
  month: number;
  type: TransactionType;
  total: string;
}

interface CategoryExpenseRow {
  categoryId: string | null;
  categoryName: string | null;
  totalAmount: string;
}

export interface MonthlyTotal {
  month: number;
  income: Prisma.Decimal;
  expenses: Prisma.Decimal;
}

export interface MonthlyAggregationOptions {
  /** Calendar year the range belongs to. */
  year: number;
  /** First month in the range (1-12). */
  startMonth: number;
  /** Number of consecutive months in the range. */
  monthCount: number;
  /** Inclusive YYYY-MM-DD start date. */
  startDate: string;
  /** YYYY-MM-DD end date, inclusive or exclusive per `endInclusive`. */
  endDate: string;
  /** When true the SQL uses `<= endDate`; otherwise `< endDate`. */
  endInclusive: boolean;
}

export interface CategoryExpenseAggregate {
  categoryId: string | null;
  categoryName: string;
  amount: Prisma.Decimal;
}

export interface CategorySpendingAggregate {
  totalExpenses: Prisma.Decimal;
  categories: CategoryExpenseAggregate[];
}

export interface CategoryDateRange {
  startDate?: string;
  endDate?: string;
}

/**
 * Shared dashboard/report aggregation. The dashboard endpoints and the report
 * exporter both call these functions so the same period always produces the
 * same decimal totals. Every query is scoped by the authenticated user's ID.
 */
export async function aggregateMonthlyTotals(
  prisma: PrismaService,
  userId: string,
  options: MonthlyAggregationOptions,
): Promise<MonthlyTotal[]> {
  const rows = options.endInclusive
    ? await prisma.$queryRaw<MonthlyAggregateRow[]>`
        SELECT
          EXTRACT(MONTH FROM "transactionDate")::int AS "month",
          "type"::text AS "type",
          SUM("amount")::text AS "total"
        FROM "transactions"
        WHERE "userId" = ${userId}::uuid
          AND "transactionDate" >= ${options.startDate}::date
          AND "transactionDate" <= ${options.endDate}::date
        GROUP BY 1, 2
        ORDER BY 1
      `
    : await prisma.$queryRaw<MonthlyAggregateRow[]>`
        SELECT
          EXTRACT(MONTH FROM "transactionDate")::int AS "month",
          "type"::text AS "type",
          SUM("amount")::text AS "total"
        FROM "transactions"
        WHERE "userId" = ${userId}::uuid
          AND "transactionDate" >= ${options.startDate}::date
          AND "transactionDate" < ${options.endDate}::date
        GROUP BY 1, 2
        ORDER BY 1
      `;

  const allowedMonths = new Set(
    Array.from(
      { length: options.monthCount },
      (_unused, index) => options.startMonth + index,
    ),
  );
  const totalsByMonth = new Map<
    number,
    { income: Prisma.Decimal; expenses: Prisma.Decimal }
  >();

  for (const row of rows) {
    const month = Number(row.month);
    if (!allowedMonths.has(month)) {
      continue;
    }

    const totals = totalsByMonth.get(month) ?? {
      income: new Prisma.Decimal(0),
      expenses: new Prisma.Decimal(0),
    };
    const amount = new Prisma.Decimal(row.total);

    if (row.type === TransactionType.INCOME) {
      totals.income = totals.income.plus(amount);
    } else if (row.type === TransactionType.EXPENSE) {
      totals.expenses = totals.expenses.plus(amount);
    }
    totalsByMonth.set(month, totals);
  }

  return Array.from({ length: options.monthCount }, (_unused, index) => {
    const month = options.startMonth + index;
    const totals = totalsByMonth.get(month);
    return {
      month,
      income: totals?.income ?? new Prisma.Decimal(0),
      expenses: totals?.expenses ?? new Prisma.Decimal(0),
    };
  });
}

/**
 * Aggregates EXPENSE transactions by category. Optional dates are inclusive
 * UTC YYYY-MM-DD bounds. Uncategorized transactions (including those whose
 * category was deleted) are grouped under a null category ID.
 */
export async function aggregateCategorySpending(
  prisma: PrismaService,
  userId: string,
  range: CategoryDateRange = {},
): Promise<CategorySpendingAggregate> {
  const startCondition = range.startDate
    ? Prisma.sql`AND t."transactionDate" >= ${range.startDate}::date`
    : Prisma.empty;
  const endCondition = range.endDate
    ? Prisma.sql`AND t."transactionDate" <= ${range.endDate}::date`
    : Prisma.empty;

  const categoryQuery = Prisma.sql`
    SELECT
      t."categoryId"::text AS "categoryId",
      c."name" AS "categoryName",
      SUM(t."amount")::text AS "totalAmount"
    FROM "transactions" t
    LEFT JOIN "categories" c
      ON c."id" = t."categoryId"
      AND c."userId" = t."userId"
    WHERE t."userId" = ${userId}::uuid
      AND t."type" = 'EXPENSE'
      ${startCondition}
      ${endCondition}
    GROUP BY t."categoryId", c."name"
    ORDER BY SUM(t."amount") DESC, c."name" ASC NULLS LAST, t."categoryId" ASC NULLS LAST
  `;

  const rows = await prisma.$queryRaw<CategoryExpenseRow[]>(categoryQuery);

  const categories = rows.map((row) => ({
    categoryId: row.categoryId,
    categoryName:
      row.categoryId === null
        ? UNCATEGORIZED_CATEGORY_NAME
        : (row.categoryName ?? UNCATEGORIZED_CATEGORY_NAME),
    amount: new Prisma.Decimal(row.totalAmount),
  }));

  const totalExpenses = categories.reduce(
    (total, row) => total.plus(row.amount),
    new Prisma.Decimal(0),
  );

  return { totalExpenses, categories };
}
