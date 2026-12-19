import { Injectable } from '@nestjs/common';
import { Prisma, TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  serializeTransaction,
  TRANSACTION_SELECT,
} from '../transactions/transactions.service.js';
import {
  aggregateCategorySpending,
  aggregateMonthlyTotals,
} from './dashboard-aggregation.js';
import type { DashboardSummaryDto } from './dto/dashboard-summary.dto.js';
import type { CategorySpendingQueryDto } from './dto/category-spending-query.dto.js';
import type {
  CategoryExpenseDto,
  CategorySpendingReportDto,
} from './dto/category-spending.dto.js';
import {
  MONTHLY_REPORT_DEFAULT_MONTHS,
  type MonthlyReportQueryDto,
} from './dto/monthly-report-query.dto.js';
import type {
  MonthlyReportDto,
  MonthlySummaryDto,
} from './dto/monthly-report.dto.js';
import {
  RECENT_TRANSACTIONS_DEFAULT_LIMIT,
  type RecentTransactionsQueryDto,
} from './dto/recent-transactions-query.dto.js';
import type { RecentTransactionsDto } from './dto/recent-transactions.dto.js';

export interface UtcMonthRange {
  /** First day of the month at 00:00 UTC (inclusive). */
  start: Date;
  /** First day of the next month at 00:00 UTC (exclusive). */
  end: Date;
}

/**
 * Returns the calendar month containing `now` as a half-open UTC range.
 * Transaction dates are stored as UTC date-only values, so monthly summaries
 * use the same UTC boundaries as the transaction date filters.
 */
export function getUtcMonthRange(now: Date): UtcMonthRange {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return {
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 1)),
  };
}

interface TransactionTypeSum {
  type: TransactionType;
  _sum: { amount: Prisma.Decimal | null };
}

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sumByType(
  groups: TransactionTypeSum[],
  type: TransactionType,
): Prisma.Decimal {
  return groups
    .filter((group) => group.type === type)
    .reduce(
      (total, group) => total.plus(group._sum.amount ?? new Prisma.Decimal(0)),
      new Prisma.Decimal(0),
    );
}

/**
 * Dashboard financial aggregations. Every query is scoped by the authenticated
 * user's ID; balances are calculated from decimal aggregates and never stored.
 */
@Injectable()
export class DashboardService {
  constructor(protected readonly prisma: PrismaService) {}

  async getSummary(userId: string): Promise<DashboardSummaryDto> {
    const { start, end } = getUtcMonthRange(new Date());

    const [allTimeGroups, monthlyGroups] = await this.prisma.$transaction([
      this.prisma.transaction.groupBy({
        by: ['type'],
        where: { userId },
        _sum: { amount: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['type'],
        where: {
          userId,
          transactionDate: { gte: start, lt: end },
        },
        _sum: { amount: true },
      }),
    ]);

    const totalIncome = sumByType(allTimeGroups, TransactionType.INCOME);
    const totalExpenses = sumByType(allTimeGroups, TransactionType.EXPENSE);
    const monthlyIncome = sumByType(monthlyGroups, TransactionType.INCOME);
    const monthlyExpenses = sumByType(monthlyGroups, TransactionType.EXPENSE);

    return {
      totalIncome: totalIncome.toFixed(2),
      totalExpenses: totalExpenses.toFixed(2),
      balance: totalIncome.minus(totalExpenses).toFixed(2),
      monthlyIncome: monthlyIncome.toFixed(2),
      monthlyExpenses: monthlyExpenses.toFixed(2),
      monthlyBalance: monthlyIncome.minus(monthlyExpenses).toFixed(2),
    };
  }

  /**
   * Returns monthly totals for January through `months` of the selected year.
   * A single grouped query aggregates the whole range by month and type, and
   * months without transactions are filled with zero totals.
   */
  async getMonthlyReport(
    userId: string,
    query: MonthlyReportQueryDto = {},
  ): Promise<MonthlyReportDto> {
    const year = query.year ?? new Date().getUTCFullYear();
    const months = query.months ?? MONTHLY_REPORT_DEFAULT_MONTHS;
    const startDate = formatUtcDate(new Date(Date.UTC(year, 0, 1)));
    const endDate = formatUtcDate(new Date(Date.UTC(year, months, 1)));

    const monthlyTotals = await aggregateMonthlyTotals(this.prisma, userId, {
      year,
      startMonth: 1,
      monthCount: months,
      startDate,
      endDate,
      endInclusive: false,
    });

    const monthlySummaries: MonthlySummaryDto[] = monthlyTotals.map(
      ({ month, income, expenses }) => ({
        month,
        year,
        totalIncome: income.toFixed(2),
        totalExpenses: expenses.toFixed(2),
        balance: income.minus(expenses).toFixed(2),
      }),
    );

    return { months: monthlySummaries };
  }

  /**
   * Aggregates the authenticated user's EXPENSE transactions by category in
   * one grouped query. Optional dates are inclusive UTC YYYY-MM-DD bounds.
   * Uncategorized transactions (including those whose category was deleted)
   * are grouped under a null category ID.
   */
  async getCategorySpending(
    userId: string,
    query: CategorySpendingQueryDto = {},
  ): Promise<CategorySpendingReportDto> {
    const { totalExpenses, categories: categoryTotals } =
      await aggregateCategorySpending(this.prisma, userId, {
        startDate: query.startDate,
        endDate: query.endDate,
      });

    const categories: CategoryExpenseDto[] = categoryTotals.map((row) => ({
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      totalAmount: row.amount.toFixed(2),
      percentage: totalExpenses.isZero()
        ? '0.00'
        : row.amount.div(totalExpenses).times(100).toFixed(2),
    }));

    return {
      totalExpenses: totalExpenses.toFixed(2),
      categories,
    };
  }

  /**
   * Returns the authenticated user's latest transactions, optionally filtered
   * by type. Uses the canonical transaction serializer so amounts, dates and
   * category summaries match the Transactions endpoints.
   */
  async getRecentTransactions(
    userId: string,
    query: RecentTransactionsQueryDto = {},
  ): Promise<RecentTransactionsDto> {
    const limit = query.limit ?? RECENT_TRANSACTIONS_DEFAULT_LIMIT;

    const transactions = await this.prisma.transaction.findMany({
      where: {
        userId,
        ...(query.type !== undefined ? { type: query.type } : {}),
      },
      orderBy: [
        { transactionDate: 'desc' },
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      take: limit,
      select: TRANSACTION_SELECT,
    });

    return { transactions: transactions.map(serializeTransaction) };
  }
}
