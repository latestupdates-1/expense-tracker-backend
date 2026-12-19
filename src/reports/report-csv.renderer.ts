import { TransactionType } from '../generated/prisma/client.js';
import type { ReportData, ReportTransaction } from './report.types.js';
import { formatCsvAmount, formatShare } from './report-format.js';

export const CSV_BOM = '\uFEFF';
export const CSV_CRLF = '\r\n';

const CSV_INJECTION_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escapes a user-controlled text field for RFC 4180 CSV. Values that could be
 * interpreted as spreadsheet formulas are prefixed with a single quote. This
 * must only be used for text fields, never for numeric/date fields.
 */
export function escapeCsvText(value: string): string {
  const neutralized = CSV_INJECTION_PREFIX.test(value)
    ? `'${value}`
    : value;

  return /[",\r\n]/.test(neutralized)
    ? `"${neutralized.replace(/"/g, '""')}"`
    : neutralized;
}

function csvRow(values: string[]): string {
  return `${values.join(',')}${CSV_CRLF}`;
}

export function renderCsvTransactionHeader(): string {
  return `${CSV_BOM}${csvRow([
    'Date',
    'Description',
    'Type',
    'Category',
    'Amount',
    'Currency',
  ])}`;
}

export function renderCsvTransactionRow(
  transaction: ReportTransaction,
  currency: string,
): string {
  const signedAmount =
    transaction.type === TransactionType.EXPENSE
      ? `-${formatCsvAmount(transaction.amount)}`
      : formatCsvAmount(transaction.amount);
  const typeLabel =
    transaction.type === TransactionType.INCOME ? 'Income' : 'Expense';

  return csvRow([
    transaction.date,
    escapeCsvText(transaction.description),
    typeLabel,
    escapeCsvText(transaction.categoryName),
    signedAmount,
    currency,
  ]);
}

export function renderSummaryCsv(data: ReportData): string {
  let output = `${CSV_BOM}${csvRow(['Month', 'Income', 'Expenses', 'Net'])}`;

  for (const month of data.months) {
    output += csvRow([
      `${data.meta.periodLabel}-${String(month.month).padStart(2, '0')}`,
      formatCsvAmount(month.income),
      formatCsvAmount(month.expenses),
      formatCsvAmount(month.net),
    ]);
  }

  output += csvRow([
    'Total',
    formatCsvAmount(data.totals.income),
    formatCsvAmount(data.totals.expenses),
    formatCsvAmount(data.totals.net),
  ]);

  return output;
}

export function renderCategoriesCsv(data: ReportData): string {
  let output = `${CSV_BOM}${csvRow(['Category', 'Amount', 'Share'])}`;

  for (const category of data.categories) {
    output += csvRow([
      escapeCsvText(category.name),
      formatCsvAmount(category.amount),
      formatShare(category.share),
    ]);
  }

  output += csvRow(['Total', formatCsvAmount(data.totals.expenses), '']);

  return output;
}
