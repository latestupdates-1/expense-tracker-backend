import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  aggregateCategorySpending,
  aggregateMonthlyTotals,
  UNCATEGORIZED_CATEGORY_NAME,
} from '../dashboard/dashboard-aggregation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { throwIfAborted } from './report-abort.js';
import { formatGeneratedAt } from './report-period.js';
import type { NormalizedReportQuery, ReportPeriod } from './report-period.js';
import type {
  ReportCategory,
  ReportData,
  ReportMonthSummary,
  ReportTransaction,
  ReportTotals,
} from './report.types.js';

const REPORT_TRANSACTION_SELECT = {
  id: true,
  description: true,
  amount: true,
  type: true,
  transactionDate: true,
  category: { select: { name: true } },
  createdAt: true,
} satisfies Prisma.TransactionSelect;

type ReportTransactionRecord = Prisma.TransactionGetPayload<{
  select: typeof REPORT_TRANSACTION_SELECT;
}>;

export const REPORT_TRANSACTION_BATCH_SIZE = 500;

function parseUtcDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function formatUtcDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function serializeReportTransaction(
  transaction: ReportTransactionRecord,
): ReportTransaction {
  return {
    id: transaction.id,
    date: formatUtcDate(transaction.transactionDate),
    description: transaction.description,
    type: transaction.type,
    categoryName:
      transaction.category?.name ?? UNCATEGORIZED_CATEGORY_NAME,
    amount: transaction.amount,
    createdAt: transaction.createdAt,
  };
}

interface TransactionCursor {
  date: Date;
  createdAt: Date;
  id: string;
}

/**
 * Builds report data from the same shared aggregation used by the dashboard
 * endpoints. Every query is scoped by the authenticated user's ID.
 */
@Injectable()
export class ReportBuilderService {
  constructor(protected readonly prisma: PrismaService) {}

  async countTransactions(
    userId: string,
    period: ReportPeriod,
  ): Promise<number> {
    return this.prisma.transaction.count({
      where: {
        userId,
        transactionDate: {
          gte: parseUtcDate(period.startDate),
          lte: parseUtcDate(period.endDate),
        },
      },
    });
  }

  async buildReport(
    user: AuthenticatedUser,
    query: NormalizedReportQuery,
    period: ReportPeriod,
    transactionCount: number,
    includeTransactions: boolean,
    transactionLimit: number,
    signal: AbortSignal,
  ): Promise<ReportData> {
    throwIfAborted(signal);

    const [monthlyTotals, categorySpending, transactions] = await Promise.all([
      aggregateMonthlyTotals(this.prisma, user.id, {
        year: period.year,
        startMonth: period.type === 'monthly' ? (period.month as number) : 1,
        monthCount: period.monthCount,
        startDate: period.startDate,
        endDate: period.endDate,
        endInclusive: true,
      }),
      aggregateCategorySpending(this.prisma, user.id, {
        startDate: period.startDate,
        endDate: period.endDate,
      }),
      includeTransactions
        ? this.listTransactions(user.id, period, transactionLimit)
        : Promise.resolve([]),
    ]);

    throwIfAborted(signal);

    const totals = this.buildTotals(monthlyTotals, transactionCount);
    const months: ReportMonthSummary[] =
      period.type === 'yearly'
        ? monthlyTotals.map(({ month, income, expenses }) => ({
            month,
            income,
            expenses,
            net: income.minus(expenses),
          }))
        : [];

    return {
      meta: {
        type: query.type,
        periodLabel: period.label,
        ...(period.partialLabel
          ? { partialLabel: period.partialLabel }
          : {}),
        startDate: period.startDate,
        endDate: period.endDate,
        partial: period.partial,
        generatedAt: formatGeneratedAt(new Date(), query.tz),
        currency: query.currency,
        userDisplayName: user.name,
      },
      totals,
      months,
      categories: this.buildCategories(
        categorySpending.categories,
        categorySpending.totalExpenses,
      ),
      transactions,
    };
  }

  /** Streams transactions in deterministic date/createdAt/id order. */
  async *iterateTransactions(
    userId: string,
    period: ReportPeriod,
    signal: AbortSignal,
    batchSize = REPORT_TRANSACTION_BATCH_SIZE,
  ): AsyncGenerator<ReportTransaction> {
    let cursor: TransactionCursor | null = null;

    while (true) {
      throwIfAborted(signal);

      const records: ReportTransactionRecord[] =
        await this.prisma.transaction.findMany({
        where: {
          userId,
          transactionDate: {
            gte: parseUtcDate(period.startDate),
            lte: parseUtcDate(period.endDate),
          },
          ...(cursor
            ? {
                OR: [
                  { transactionDate: { gt: cursor.date } },
                  {
                    transactionDate: cursor.date,
                    createdAt: { gt: cursor.createdAt },
                  },
                  {
                    transactionDate: cursor.date,
                    createdAt: cursor.createdAt,
                    id: { gt: cursor.id },
                  },
                ],
              }
            : {}),
        },
        orderBy: [
          { transactionDate: 'asc' },
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
        take: batchSize,
        select: REPORT_TRANSACTION_SELECT,
      });

      if (records.length === 0) {
        return;
      }

      for (const record of records) {
        yield serializeReportTransaction(record);
      }

      const last: ReportTransactionRecord = records[records.length - 1];
      cursor = {
        date: last.transactionDate,
        createdAt: last.createdAt,
        id: last.id,
      };

      if (records.length < batchSize) {
        return;
      }
    }
  }

  private async listTransactions(
    userId: string,
    period: ReportPeriod,
    limit: number,
  ): Promise<ReportTransaction[]> {
    const records = await this.prisma.transaction.findMany({
      where: {
        userId,
        transactionDate: {
          gte: parseUtcDate(period.startDate),
          lte: parseUtcDate(period.endDate),
        },
      },
      orderBy: [
        { transactionDate: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      take: limit,
      select: REPORT_TRANSACTION_SELECT,
    });

    return records.map(serializeReportTransaction);
  }

  private buildTotals(
    monthlyTotals: Array<{
      income: Prisma.Decimal;
      expenses: Prisma.Decimal;
    }>,
    transactionCount: number,
  ): ReportTotals {
    const income = monthlyTotals.reduce(
      (total, month) => total.plus(month.income),
      new Prisma.Decimal(0),
    );
    const expenses = monthlyTotals.reduce(
      (total, month) => total.plus(month.expenses),
      new Prisma.Decimal(0),
    );
    const net = income.minus(expenses);

    return {
      income,
      expenses,
      net,
      transactionCount,
      savingsRate: income.isZero()
        ? null
        : net.div(income).times(100),
    };
  }

  private buildCategories(
    categories: Array<{
      categoryName: string;
      amount: Prisma.Decimal;
    }>,
    totalExpenses: Prisma.Decimal,
  ): ReportCategory[] {
    return categories
      .map((category) => ({
        name: category.categoryName,
        amount: category.amount,
        share: totalExpenses.isZero()
          ? new Prisma.Decimal(0)
          : category.amount.div(totalExpenses).times(100),
      }))
      .sort(
        (a, b) =>
          b.amount.comparedTo(a.amount) || a.name.localeCompare(b.name),
      );
  }
}
