import { Writable } from 'node:stream';
import { Prisma, TransactionType } from '../generated/prisma/client.js';
import {
  countReportPdfPages,
  streamReportPdf,
} from './report-pdf.renderer.js';
import type { ReportData, ReportTransaction } from './report.types.js';

const decimal = (value: string) => new Prisma.Decimal(value);

function makeTransactions(count: number): ReportTransaction[] {
  return Array.from({ length: count }, (_unused, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    date: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
    description:
      index % 5 === 0
        ? 'A very long description that should wrap across multiple lines in the transaction table without splitting the row or overlapping the next record'
        : `Transaction ${index + 1}`,
    type: index % 3 === 0 ? TransactionType.INCOME : TransactionType.EXPENSE,
    categoryName: index % 4 === 0 ? 'Uncategorized' : 'Food',
    amount: decimal(index % 3 === 0 ? '100.00' : '12.34'),
    createdAt: new Date(`2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`),
  }));
}

function makeData(transactions: ReportTransaction[] = []): ReportData {
  return {
    meta: {
      type: 'yearly',
      periodLabel: '2026',
      partialLabel: 'Year to date',
      startDate: '2026-01-01',
      endDate: '2026-12-18',
      partial: true,
      generatedAt: 'Dec 18, 2026, 12:00',
      currency: 'USD',
      userDisplayName: 'Test User',
    },
    totals: {
      income: decimal('1000.00'),
      expenses: decimal('400.00'),
      net: decimal('600.00'),
      transactionCount: transactions.length || 2,
      savingsRate: decimal('60'),
    },
    months: Array.from({ length: 12 }, (_unused, index) => ({
      month: index + 1,
      income: decimal('100.00'),
      expenses: decimal('40.00'),
      net: decimal('60.00'),
    })),
    categories: [
      { name: 'Food', amount: decimal('300.00'), share: decimal('75') },
      { name: 'Uncategorized', amount: decimal('100.00'), share: decimal('25') },
      { name: 'Tiny', amount: decimal('0.01'), share: decimal('0.0025') },
    ],
    transactions,
  };
}

function renderToBuffer(
  data: ReportData,
  includeTransactions: boolean,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });

  return streamReportPdf(
    data,
    { includeTransactions },
    sink,
  ).then(() => Buffer.concat(chunks));
}

describe('PDF report renderer', () => {
  it('produces a valid PDF with title and author metadata', async () => {
    const data = makeData(makeTransactions(2));
    const buffer = await renderToBuffer(data, true);
    const text = buffer.toString('latin1');

    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(text).toContain('/Title');
    expect(text).toContain('2026');
    expect(text).toContain('My Finance');
    expect(text).toContain('/Author');
  });

  it('paginates large transaction tables and counts pages twice consistently', async () => {
    const data = makeData(makeTransactions(120));
    const pages = await countReportPdfPages(data, {
      includeTransactions: true,
    });

    expect(pages).toBeGreaterThan(1);

    const buffer = await renderToBuffer(data, true);
    const pageObjects = buffer
      .toString('latin1')
      .match(/\/Type \/Page\b/g);
    expect(pageObjects?.length).toBe(pages);
  });

  it('renders a monthly report without transactions', async () => {
    const data = makeData();
    data.meta = {
      ...data.meta,
      type: 'monthly',
      periodLabel: 'December 2026',
      partialLabel: 'Month to date',
    };
    data.months = [];

    const pages = await countReportPdfPages(data, {
      includeTransactions: false,
    });
    expect(pages).toBe(1);

    const buffer = await renderToBuffer(data, false);
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
