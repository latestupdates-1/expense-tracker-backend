import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import {
  CATEGORY_ID_INVALID_MESSAGE,
  TRANSACTION_DATE_FORMAT_MESSAGE,
  TRANSACTION_DATE_INVALID_MESSAGE,
} from './create-transaction.dto.js';
import {
  FindTransactionsQueryDto,
  TRANSACTION_DATE_RANGE_MESSAGE,
  TRANSACTION_LIST_DEFAULT_LIMIT,
  TRANSACTION_LIST_DEFAULT_PAGE,
  TRANSACTION_LIST_MAX_LIMIT,
  TRANSACTION_SEARCH_MAX_LENGTH,
} from './find-transactions-query.dto.js';

describe('FindTransactionsQueryDto', () => {
  const categoryId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';

  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(FindTransactionsQueryDto, input);
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const fields = errors.flatMap((error) =>
      Object.values(error.constraints ?? {}).map((message) => ({
        field: error.property,
        message,
      })),
    );

    return { dto, errors, fields };
  };

  it('accepts an empty query and leaves defaults to the service', async () => {
    const { dto, errors } = await validateDto({});

    expect(errors).toHaveLength(0);
    expect(dto.type).toBeUndefined();
    expect(dto.categoryId).toBeUndefined();
    expect(dto.startDate).toBeUndefined();
    expect(dto.endDate).toBeUndefined();
    expect(dto.search).toBeUndefined();
    expect(dto.page).toBeUndefined();
    expect(dto.limit).toBeUndefined();
    expect(dto.sortBy).toBeUndefined();
    expect(dto.sortOrder).toBeUndefined();
  });

  it('accepts all valid filters combined and converts numeric query strings', async () => {
    const { dto, errors } = await validateDto({
      type: TransactionType.EXPENSE,
      categoryId,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      search: '  lunch  ',
      page: '2',
      limit: '50',
      sortBy: 'createdAt',
      sortOrder: 'asc',
    });

    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject({
      type: TransactionType.EXPENSE,
      categoryId,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      search: 'lunch',
      page: 2,
      limit: 50,
      sortBy: 'createdAt',
      sortOrder: 'asc',
    });
    expect(typeof dto.page).toBe('number');
    expect(typeof dto.limit).toBe('number');
  });

  it('defines sensible pagination defaults and a maximum page size', () => {
    expect(TRANSACTION_LIST_DEFAULT_PAGE).toBe(1);
    expect(TRANSACTION_LIST_DEFAULT_LIMIT).toBe(20);
    expect(TRANSACTION_LIST_MAX_LIMIT).toBe(100);
  });

  it('accepts boundary dates and equal start/end dates', async () => {
    const equal = await validateDto({
      startDate: '2024-02-29',
      endDate: '2024-02-29',
    });
    expect(equal.errors).toHaveLength(0);

    const startOnly = await validateDto({ startDate: '2026-01-01' });
    expect(startOnly.errors).toHaveLength(0);

    const endOnly = await validateDto({ endDate: '2026-12-31' });
    expect(endOnly.errors).toHaveLength(0);
  });

  it('rejects a startDate later than endDate', async () => {
    const { fields } = await validateDto({
      startDate: '2026-12-31',
      endDate: '2026-12-01',
    });

    expect(fields).toContainEqual({
      field: 'endDate',
      message: TRANSACTION_DATE_RANGE_MESSAGE,
    });
  });

  it('skips the range check when a date is invalid and reports the date error', async () => {
    const { fields } = await validateDto({
      startDate: '2026-12-31',
      endDate: 'not-a-date',
    });

    expect(fields).toContainEqual({
      field: 'endDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });
    expect(fields).not.toContainEqual({
      field: 'endDate',
      message: TRANSACTION_DATE_RANGE_MESSAGE,
    });
  });

  it('rejects invalid or impossible startDate/endDate values', async () => {
    for (const field of ['startDate', 'endDate'] as const) {
      const malformed = await validateDto({ [field]: '17-12-2026' });
      expect(malformed.fields).toContainEqual({
        field,
        message: TRANSACTION_DATE_FORMAT_MESSAGE,
      });

      const datetime = await validateDto({
        [field]: '2026-12-17T00:00:00.000Z',
      });
      expect(datetime.fields).toContainEqual({
        field,
        message: TRANSACTION_DATE_FORMAT_MESSAGE,
      });

      const impossible = await validateDto({ [field]: '2026-02-30' });
      expect(impossible.fields).toContainEqual({
        field,
        message: TRANSACTION_DATE_INVALID_MESSAGE,
      });
    }
  });

  it('rejects an invalid type', async () => {
    const { fields } = await validateDto({ type: 'TRANSFER' });

    expect(fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });
  });

  it('rejects an invalid categoryId', async () => {
    for (const invalid of ['not-a-uuid', '', '123']) {
      const { fields } = await validateDto({ categoryId: invalid });
      expect(fields).toContainEqual({
        field: 'categoryId',
        message: CATEGORY_ID_INVALID_MESSAGE,
      });
    }
  });

  it('trims search and accepts a blank or maximum-length search', async () => {
    const trimmed = await validateDto({ search: '  coffee  ' });
    expect(trimmed.errors).toHaveLength(0);
    expect(trimmed.dto.search).toBe('coffee');

    const blank = await validateDto({ search: '   ' });
    expect(blank.errors).toHaveLength(0);
    expect(blank.dto.search).toBe('');

    const max = await validateDto({
      search: 'a'.repeat(TRANSACTION_SEARCH_MAX_LENGTH),
    });
    expect(max.errors).toHaveLength(0);
  });

  it('rejects a non-string or oversized search', async () => {
    const arraySearch = await validateDto({ search: ['a', 'b'] });
    expect(arraySearch.fields).toContainEqual({
      field: 'search',
      message: 'Search must be a string',
    });

    const tooLong = await validateDto({
      search: 'a'.repeat(TRANSACTION_SEARCH_MAX_LENGTH + 1),
    });
    expect(tooLong.fields).toContainEqual({
      field: 'search',
      message: `Search must not exceed ${TRANSACTION_SEARCH_MAX_LENGTH} characters`,
    });
  });

  it('rejects invalid page values', async () => {
    const cases: Array<[unknown, string]> = [
      ['abc', 'Page must be an integer'],
      ['1.5', 'Page must be an integer'],
      ['0', 'Page must be at least 1'],
      ['-1', 'Page must be at least 1'],
    ];

    for (const [page, message] of cases) {
      const { fields } = await validateDto({ page });
      expect(fields).toContainEqual({ field: 'page', message });
    }
  });

  it('rejects invalid limit values', async () => {
    const cases: Array<[unknown, string]> = [
      ['abc', 'Limit must be an integer'],
      ['2.5', 'Limit must be an integer'],
      ['0', 'Limit must be at least 1'],
      ['-5', 'Limit must be at least 1'],
      ['101', 'Limit must not exceed 100'],
    ];

    for (const [limit, message] of cases) {
      const { fields } = await validateDto({ limit });
      expect(fields).toContainEqual({ field: 'limit', message });
    }

    const max = await validateDto({
      limit: String(TRANSACTION_LIST_MAX_LIMIT),
    });
    expect(max.errors).toHaveLength(0);
    expect(max.dto.limit).toBe(TRANSACTION_LIST_MAX_LIMIT);

    const min = await validateDto({ limit: '1' });
    expect(min.errors).toHaveLength(0);
    expect(min.dto.limit).toBe(1);
  });

  it('rejects invalid sortBy and sortOrder values', async () => {
    const invalidSortBy = await validateDto({ sortBy: 'amount' });
    expect(invalidSortBy.fields).toContainEqual({
      field: 'sortBy',
      message: 'Sort by must be one of: transactionDate, createdAt',
    });

    const invalidSortOrder = await validateDto({ sortOrder: 'ASC' });
    expect(invalidSortOrder.fields).toContainEqual({
      field: 'sortOrder',
      message: 'Sort order must be one of: asc, desc',
    });
  });

  it('rejects unexpected properties such as userId', async () => {
    const { fields } = await validateDto({
      userId: '11111111-1111-4111-8111-111111111111',
    });

    expect(fields).toContainEqual({
      field: 'userId',
      message: 'property userId should not exist',
    });
  });
});
