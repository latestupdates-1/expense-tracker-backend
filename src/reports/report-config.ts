import { ConfigService } from '@nestjs/config';

export const REPORT_DEFAULT_CURRENCY_FALLBACK = 'USD';
export const REPORT_PDF_MAX_TRANSACTIONS_DEFAULT = 5000;
export const REPORT_CSV_MAX_TRANSACTIONS_DEFAULT = 100000;
export const REPORT_MAX_CONCURRENT_EXPORTS = 2;

/**
 * Upper bound for a single export. It is deliberately generous: the row caps
 * keep generation bounded, while this protects against a stalled client or a
 * database that never answers.
 */
export const REPORT_EXPORT_TIMEOUT_MS = 120_000;

export interface ReportLimits {
  defaultCurrency: string;
  pdfMaxTransactions: number;
  csvMaxTransactions: number;
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Reads report limits from validated configuration. */
export function getReportLimits(configService: ConfigService): ReportLimits {
  return {
    defaultCurrency:
      configService.get<string>('REPORT_DEFAULT_CURRENCY') ??
      REPORT_DEFAULT_CURRENCY_FALLBACK,
    pdfMaxTransactions: parsePositiveInteger(
      configService.get<string>('REPORT_PDF_MAX_TRANSACTIONS'),
      REPORT_PDF_MAX_TRANSACTIONS_DEFAULT,
    ),
    csvMaxTransactions: parsePositiveInteger(
      configService.get<string>('REPORT_CSV_MAX_TRANSACTIONS'),
      REPORT_CSV_MAX_TRANSACTIONS_DEFAULT,
    ),
  };
}
