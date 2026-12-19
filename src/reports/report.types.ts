import type { Prisma, TransactionType } from '../generated/prisma/client.js';

export interface ReportMeta {
  type: 'monthly' | 'yearly';
  periodLabel: string;
  partialLabel?: string;
  startDate: string;
  endDate: string;
  partial: boolean;
  generatedAt: string;
  currency: string;
  userDisplayName?: string;
}

export interface ReportTotals {
  income: Prisma.Decimal;
  expenses: Prisma.Decimal;
  net: Prisma.Decimal;
  transactionCount: number;
  savingsRate: Prisma.Decimal | null;
}

export interface ReportMonthSummary {
  month: number;
  income: Prisma.Decimal;
  expenses: Prisma.Decimal;
  net: Prisma.Decimal;
}

export interface ReportCategory {
  name: string;
  amount: Prisma.Decimal;
  /** Exact percentage of total expenses (0-100). */
  share: Prisma.Decimal;
}

export interface ReportTransaction {
  id: string;
  date: string;
  description: string;
  type: TransactionType;
  categoryName: string;
  amount: Prisma.Decimal;
  createdAt: Date;
}

export interface ReportData {
  meta: ReportMeta;
  totals: ReportTotals;
  months: ReportMonthSummary[];
  categories: ReportCategory[];
  /** Present when transactions are needed for the requested output. */
  transactions: ReportTransaction[];
}
