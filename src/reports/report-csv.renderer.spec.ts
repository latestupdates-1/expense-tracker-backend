import { Prisma, TransactionType } from '../generated/prisma/client.js';
import {
  CSV_BOM,
  escapeCsvText,
  renderCategoriesCsv,
  renderCsvTransactionHeader,
  renderCsvTransactionRow,
  renderSummaryCsv,
} from './report-csv.renderer.js';
import type { ReportData, ReportTransaction } from './report.types.js';

const decimal = (value: string) => new Prisma.Decimal(value);

function baseData(overrides: Partial<ReportData> = {}): ReportData {
  return {
    meta: {
      type: 'yearly',
      periodLabel: '2026',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      partial: false,
      generatedAt: 'Dec 18, 2026, 12:00',
      currency: 'USD',
      userDisplayName: 'Test User',
    },
    totals: {
      income: decimal('1000.00'),
      expenses: decimal('400.00'),
      net: decimal('600.00'),
      transactionCount: 2,
      savingsRate: decimal('60'),
    },
    months: [],
    categories: [],
    transactions: [],
    ...overrides,
  };
}

function transaction(
  overrides: Partial<ReportTransaction> = {},
): ReportTransaction {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    date: '2026-01-05',
    description: 'Coffee',
    type: TransactionType.EXPENSE,
    categoryName: 'Food',
    amount: decimal('4.5'),
    createdAt: new Date('2026-01-05T10:00:00.000Z'),
    ...overrides,
  };
}

describe('CSV report renderer', () => {
  it('writes the exact transaction header with BOM and CRLF', () => {
    expect(renderCsvTransactionHeader()).toBe(
      `${CSV_BOM}Date,Description,Type,Category,Amount,Currency\r\n`,
    );
  });

  it('signs amounts and leaves numeric/date fields unquoted', () => {
    expect(
      renderCsvTransactionRow(transaction(), 'USD'),
    ).toBe(`2026-01-05,Coffee,Expense,Food,-4.50,USD\r\n`);

    expect(
      renderCsvTransactionRow(
        transaction({
          type: TransactionType.INCOME,
          description: 'Salary',
          categoryName: 'Work',
          amount: decimal('1000'),
        }),
        'EUR',
      ),
    ).toBe(`2026-01-05,Salary,Income,Work,1000.00,EUR\r\n`);
  });

  it('quotes commas, quotes and newlines and neutralizes spreadsheet formulas', () => {
    expect(escapeCsvText('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvText('+cmd')).toBe("'+cmd");
    expect(escapeCsvText('-1+1')).toBe("'-1+1");
    expect(escapeCsvText('@SUM')).toBe("'@SUM");
    expect(escapeCsvText('\tTabbed')).toBe("'\tTabbed");
    expect(escapeCsvText('\rCarriage')).toBe("\"'\rCarriage\"");
    expect(escapeCsvText('a,b')).toBe('"a,b"');
    expect(escapeCsvText('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvText('line1\nline2')).toBe('"line1\nline2"');

    const row = renderCsvTransactionRow(
      transaction({
        description: '=1+2, "quoted"\nnext',
        categoryName: '@Food',
      }),
      'USD',
    );
    expect(row).toBe(
      '2026-01-05,"\'=1+2, ""quoted""\nnext",Expense,\'@Food,-4.50,USD\r\n',
    );
  });

  it('renders yearly summary rows and a total row', () => {
    const data = baseData({
      months: [
        {
          month: 1,
          income: decimal('1000'),
          expenses: decimal('400'),
          net: decimal('600'),
        },
        {
          month: 2,
          income: decimal('0'),
          expenses: decimal('0'),
          net: decimal('0'),
        },
      ],
    });
    expect(renderSummaryCsv(data)).toBe(
      `${CSV_BOM}Month,Income,Expenses,Net\r\n` +
        '2026-01,1000.00,400.00,600.00\r\n' +
        '2026-02,0.00,0.00,0.00\r\n' +
        'Total,1000.00,400.00,600.00\r\n',
    );
  });

  it('renders categories with a share and an empty total share', () => {
    const data = baseData({
      categories: [
        { name: 'Food', amount: decimal('400'), share: decimal('100') },
        { name: '=Rent', amount: decimal('0.02'), share: decimal('0.04') },
      ],
    });
    expect(renderCategoriesCsv(data)).toBe(
      `${CSV_BOM}Category,Amount,Share\r\n` +
        'Food,400.00,100.0%\r\n' +
        "'=Rent,0.02,<0.1%\r\n" +
        'Total,400.00,\r\n',
    );
  });
});
