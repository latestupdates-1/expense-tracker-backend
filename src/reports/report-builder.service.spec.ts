import { Prisma, TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReportBuilderService } from './report-builder.service.js';
import type { ReportPeriod } from './report-period.js';

const userId = '11111111-1111-4111-8111-111111111111';

const period: ReportPeriod = {
  type: 'monthly',
  year: 2026,
  month: 2,
  startDate: '2026-02-01',
  endDate: '2026-02-28',
  partial: false,
  monthCount: 1,
  label: 'February 2026',
};

function record(
  id: string,
  transactionDate: string,
  createdAt: string,
  categoryName: string | null,
) {
  return {
    id,
    description: `Transaction ${id}`,
    amount: new Prisma.Decimal('10.00'),
    type: TransactionType.EXPENSE,
    transactionDate: new Date(`${transactionDate}T00:00:00.000Z`),
    category: categoryName === null ? null : { name: categoryName },
    createdAt: new Date(createdAt),
  };
}

describe('ReportBuilderService transaction iteration', () => {
  it('uses keyset pagination and maps rows deterministically', async () => {
    const findMany = vi.fn().mockResolvedValueOnce([
      record('a', '2026-02-01', '2026-02-01T09:00:00.000Z', 'Food'),
      record('b', '2026-02-01', '2026-02-01T09:00:00.000Z', null),
    ]);
    findMany.mockResolvedValueOnce([
      record('c', '2026-02-02', '2026-02-02T09:00:00.000Z', 'Transport'),
    ]);

    const service = new ReportBuilderService({
      transaction: { findMany },
    } as unknown as PrismaService);

    const rows: Array<{ id: string; date: string; categoryName: string }> = [];
    for await (const row of service.iterateTransactions(
      userId,
      period,
      new AbortController().signal,
      2,
    )) {
      rows.push({
        id: row.id,
        date: row.date,
        categoryName: row.categoryName,
      });
    }

    expect(rows).toEqual([
      { id: 'a', date: '2026-02-01', categoryName: 'Food' },
      { id: 'b', date: '2026-02-01', categoryName: 'Uncategorized' },
      { id: 'c', date: '2026-02-02', categoryName: 'Transport' },
    ]);

    expect(findMany).toHaveBeenCalledTimes(2);
    const firstQuery = findMany.mock.calls[0][0] as {
      where: { userId: string; OR?: unknown };
      orderBy: unknown;
      take: number;
    };
    expect(firstQuery.where.userId).toBe(userId);
    expect(firstQuery.where.OR).toBeUndefined();
    expect(firstQuery.orderBy).toEqual([
      { transactionDate: 'asc' },
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(firstQuery.take).toBe(2);

    const secondQuery = findMany.mock.calls[1][0] as {
      where: {
        OR: Array<Record<string, unknown>>;
      };
    };
    expect(secondQuery.where.OR).toEqual([
      { transactionDate: { gt: new Date('2026-02-01T00:00:00.000Z') } },
      {
        transactionDate: new Date('2026-02-01T00:00:00.000Z'),
        createdAt: { gt: new Date('2026-02-01T09:00:00.000Z') },
      },
      {
        transactionDate: new Date('2026-02-01T00:00:00.000Z'),
        createdAt: new Date('2026-02-01T09:00:00.000Z'),
        id: { gt: 'b' },
      },
    ]);
  });

  it('stops when the client signal is aborted', async () => {
    const service = new ReportBuilderService({
      transaction: { findMany: vi.fn() },
    } as unknown as PrismaService);
    const controller = new AbortController();
    controller.abort(new Error('client disconnected'));

    await expect(
      service
        .iterateTransactions(userId, period, controller.signal)
        .next(),
    ).rejects.toThrow('client disconnected');
  });
});
