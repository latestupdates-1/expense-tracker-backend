import { BadRequestException } from '@nestjs/common';
import type { ApiFieldError } from '../common/validation/validation.config.js';
import type {
  ReportCsvKind,
  ReportExportQueryDto,
  ReportFormat,
  ReportType,
} from './dto/report-export-query.dto.js';

export const REPORT_DEFAULT_TIME_ZONE = 'UTC';
export const REPORT_DEFAULT_CURRENCY = 'USD';
export const REPORT_MONTH_TO_DATE_LABEL = 'Month to date';
export const REPORT_YEAR_TO_DATE_LABEL = 'Year to date';

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  /** Calendar date in the requested time zone as YYYY-MM-DD. */
  date: string;
}

export interface NormalizedReportQuery {
  type: ReportType;
  year: number;
  month?: number;
  format: ReportFormat;
  kind: ReportCsvKind;
  includeTransactions: boolean;
  currency: string;
  tz: string;
}

export interface ReportPeriod {
  type: ReportType;
  year: number;
  month?: number;
  /** Inclusive YYYY-MM-DD start date. */
  startDate: string;
  /** Inclusive YYYY-MM-DD end date (today for a partial period). */
  endDate: string;
  partial: boolean;
  /** Number of months to aggregate, starting at January. */
  monthCount: number;
  label: string;
  partialLabel?: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateParts(
  year: number,
  month: number,
  day: number,
): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Returns today's calendar date in an IANA time zone. */
export function getZonedDateParts(
  now: Date,
  timeZone: string,
): ZonedDateParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((part) => part.type === type)?.value;
    if (value === undefined) {
      throw new Error(`Unable to read ${type} for time zone ${timeZone}`);
    }
    return Number(value);
  };

  const year = get('year');
  const month = get('month');
  const day = get('day');

  return {
    year,
    month,
    day,
    date: formatDateParts(year, month, day),
  };
}

export function formatGeneratedAt(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

function monthName(month: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2024, month - 1, 1)));
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Applies defaults and validates combinations and future periods. Basic type,
 * range, currency and time-zone validation happens in the global pipe.
 */
export function normalizeReportQuery(
  query: ReportExportQueryDto,
  now: Date,
  defaultCurrency: string,
): NormalizedReportQuery {
  const tz = query.tz ?? REPORT_DEFAULT_TIME_ZONE;
  const currency = query.currency ?? defaultCurrency;
  const today = getZonedDateParts(now, tz);
  const errors: ApiFieldError[] = [];

  if (query.type === 'monthly' && query.month === undefined) {
    errors.push({
      field: 'month',
      message: 'Month is required when type is monthly',
    });
  }

  if (query.type === 'yearly' && query.month !== undefined) {
    errors.push({
      field: 'month',
      message: 'Month must not be provided when type is yearly',
    });
  }

  if (query.format === 'pdf' && query.kind !== undefined) {
    errors.push({
      field: 'kind',
      message: 'Kind is valid only when format is csv',
    });
  }

  if (query.format === 'csv' && query.includeTransactions !== undefined) {
    errors.push({
      field: 'includeTransactions',
      message: 'includeTransactions is valid only when format is pdf',
    });
  }

  if (
    query.format === 'csv' &&
    query.kind === 'summary' &&
    query.type !== 'yearly'
  ) {
    errors.push({
      field: 'kind',
      message: 'Kind summary is valid only when type is yearly',
    });
  }

  if (query.year > today.year) {
    errors.push({
      field: 'year',
      message: 'Year must not be in the future',
    });
  } else if (
    query.type === 'monthly' &&
    query.month !== undefined &&
    query.year === today.year &&
    query.month > today.month
  ) {
    errors.push({
      field: 'month',
      message: 'Month must not be in the future',
    });
  }

  if (errors.length > 0) {
    throw new BadRequestException({
      message: 'Validation failed',
      errors,
    });
  }

  return {
    type: query.type,
    year: query.year,
    month: query.month,
    format: query.format,
    kind: query.kind ?? 'transactions',
    includeTransactions:
      query.includeTransactions ?? query.type === 'monthly',
    currency,
    tz,
  };
}

/** Resolves the inclusive calendar-date range and partial-period metadata. */
export function resolveReportPeriod(
  query: NormalizedReportQuery,
  now: Date,
): ReportPeriod {
  const today = getZonedDateParts(now, query.tz);

  if (query.type === 'monthly') {
    const month = query.month as number;
    const startDate = formatDateParts(query.year, month, 1);
    const nominalEndDate = formatDateParts(
      query.year,
      month,
      daysInMonth(query.year, month),
    );
    const partial =
      today.date >= startDate && today.date <= nominalEndDate;

    return {
      type: 'monthly',
      year: query.year,
      month,
      startDate,
      endDate: partial ? today.date : nominalEndDate,
      partial,
      monthCount: 1,
      label: `${monthName(month)} ${query.year}`,
      ...(partial ? { partialLabel: REPORT_MONTH_TO_DATE_LABEL } : {}),
    };
  }

  const startDate = formatDateParts(query.year, 1, 1);
  const nominalEndDate = formatDateParts(query.year, 12, 31);
  const partial = today.date >= startDate && today.date <= nominalEndDate;

  return {
    type: 'yearly',
    year: query.year,
    startDate,
    endDate: partial ? today.date : nominalEndDate,
    partial,
    monthCount: partial ? today.month : 12,
    label: String(query.year),
    ...(partial ? { partialLabel: REPORT_YEAR_TO_DATE_LABEL } : {}),
  };
}
