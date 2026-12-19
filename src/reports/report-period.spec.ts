import type { ReportExportQueryDto } from './dto/report-export-query.dto.js';
import {
  normalizeReportQuery,
  resolveReportPeriod,
} from './report-period.js';

function query(
  overrides: Partial<ReportExportQueryDto>,
): ReportExportQueryDto {
  return {
    type: 'monthly',
    year: 2026,
    month: 12,
    format: 'pdf',
    ...overrides,
  };
}

function expectValidationError(
  input: ReportExportQueryDto,
  now: Date,
  field: string,
): void {
  try {
    normalizeReportQuery(input, now, 'USD');
    throw new Error('Expected validation failure');
  } catch (error) {
    const response = (error as { getResponse: () => unknown }).getResponse();
    expect(response).toMatchObject({
      message: 'Validation failed',
      errors: [expect.objectContaining({ field })],
    });
  }
}

describe('report period helpers', () => {
  const now = new Date('2026-12-18T12:00:00.000Z');

  describe('normalizeReportQuery', () => {
    it('applies defaults', () => {
      expect(normalizeReportQuery(query({}), now, 'EUR')).toEqual({
        type: 'monthly',
        year: 2026,
        month: 12,
        format: 'pdf',
        kind: 'transactions',
        includeTransactions: true,
        currency: 'EUR',
        tz: 'UTC',
      });

      expect(
        normalizeReportQuery(
          query({ type: 'yearly', month: undefined, format: 'csv' }),
          now,
          'USD',
        ),
      ).toMatchObject({
        includeTransactions: false,
        kind: 'transactions',
        currency: 'USD',
        tz: 'UTC',
      });
    });

    it('rejects invalid parameter combinations', () => {
      expectValidationError(query({ month: undefined }), now, 'month');
      expectValidationError(
        query({ type: 'yearly', month: 1 }),
        now,
        'month',
      );
      expectValidationError(
        query({ format: 'pdf', kind: 'transactions' }),
        now,
        'kind',
      );
      expectValidationError(
        query({ format: 'csv', includeTransactions: true }),
        now,
        'includeTransactions',
      );
      expectValidationError(
        query({ format: 'csv', kind: 'summary' }),
        now,
        'kind',
      );
    });

    it('rejects future periods based on the requested time zone', () => {
      expectValidationError(query({ year: 2027 }), now, 'year');
      expectValidationError(
        query({ year: 2026, month: 12 }),
        new Date('2026-11-30T12:00:00.000Z'),
        'month',
      );

      // 2027-01-01 00:30 in Kigali (UTC+2) is still 2026-12-31 22:30 UTC.
      const kigaliNewYear = new Date('2026-12-31T22:30:00.000Z');
      expectValidationError(
        query({ year: 2027, month: 1, tz: 'UTC' }),
        kigaliNewYear,
        'year',
      );
      expect(
        normalizeReportQuery(
          query({ year: 2027, month: 1, tz: 'Africa/Kigali' }),
          kigaliNewYear,
          'USD',
        ).year,
      ).toBe(2027);
    });
  });

  describe('resolveReportPeriod', () => {
    it('handles leap-year month boundaries', () => {
      const normalized = normalizeReportQuery(
        query({ year: 2024, month: 2 }),
        now,
        'USD',
      );
      expect(resolveReportPeriod(normalized, now)).toMatchObject({
        startDate: '2024-02-01',
        endDate: '2024-02-29',
        partial: false,
        monthCount: 1,
        label: 'February 2024',
      });
    });

    it('ends a current month at today in the requested time zone', () => {
      // In Kigali it is already 2026-12-19 while UTC is still 2026-12-18.
      const instant = new Date('2026-12-18T22:30:00.000Z');
      const normalized = normalizeReportQuery(
        query({ tz: 'Africa/Kigali' }),
        instant,
        'USD',
      );
      expect(resolveReportPeriod(normalized, instant)).toMatchObject({
        startDate: '2026-12-01',
        endDate: '2026-12-19',
        partial: true,
        partialLabel: 'Month to date',
        label: 'December 2026',
      });
    });

    it('includes only started months in a partial year', () => {
      const normalized = normalizeReportQuery(
        query({ type: 'yearly', month: undefined }),
        now,
        'USD',
      );
      expect(resolveReportPeriod(normalized, now)).toMatchObject({
        startDate: '2026-01-01',
        endDate: '2026-12-18',
        partial: true,
        monthCount: 12,
        label: '2026',
        partialLabel: 'Year to date',
      });

      const october = new Date('2026-10-05T12:00:00.000Z');
      expect(
        resolveReportPeriod(
          normalizeReportQuery(
            query({ type: 'yearly', month: undefined }),
            october,
            'USD',
          ),
          october,
        ),
      ).toMatchObject({
        startDate: '2026-01-01',
        endDate: '2026-10-05',
        partial: true,
        monthCount: 10,
      });
    });

    it('returns full calendar years for past years', () => {
      const normalized = normalizeReportQuery(
        query({ type: 'yearly', month: undefined, year: 2025 }),
        now,
        'USD',
      );
      expect(resolveReportPeriod(normalized, now)).toMatchObject({
        startDate: '2025-01-01',
        endDate: '2025-12-31',
        partial: false,
        monthCount: 12,
      });
    });
  });
});
