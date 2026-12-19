import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import {
  CATEGORY_ID_INVALID_MESSAGE,
  CreateTransactionDto,
  parseCreateTransactionInput,
  TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
  TRANSACTION_AMOUNT_MAX,
  TRANSACTION_DATE_FORMAT_MESSAGE,
  TRANSACTION_DATE_INVALID_MESSAGE,
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  validateCreateTransactionInput,
} from './create-transaction.dto.js';

describe('CreateTransactionDto', () => {
  const categoryId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
  const payload = {
    description: 'Lunch with the team',
    amount: 25.5,
    type: TransactionType.EXPENSE,
    transactionDate: '2026-12-17',
  };

  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(CreateTransactionDto, input);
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

  it('accepts a valid transaction without a category', async () => {
    const { dto, errors } = await validateDto(payload);

    expect(errors).toHaveLength(0);
    expect(dto.description).toBe('Lunch with the team');
    expect(dto.amount).toBe(25.5);
    expect(dto.type).toBe(TransactionType.EXPENSE);
    expect(dto.transactionDate).toBe('2026-12-17');
    expect(dto.categoryId).toBeUndefined();
  });

  it('accepts a valid categoryId and an explicit null categoryId', async () => {
    const withCategory = await validateDto({ ...payload, categoryId });
    expect(withCategory.errors).toHaveLength(0);
    expect(withCategory.dto.categoryId).toBe(categoryId);

    const withoutCategory = await validateDto({
      ...payload,
      categoryId: null,
    });
    expect(withoutCategory.errors).toHaveLength(0);
    expect(withoutCategory.dto.categoryId).toBeNull();
  });

  it('trims description', async () => {
    const { dto, errors } = await validateDto({
      ...payload,
      description: '  Lunch with the team  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.description).toBe('Lunch with the team');
  });

  it('accepts boundary amounts with up to 2 decimal places', async () => {
    for (const amount of [
      0.01,
      1e-2,
      10.5,
      10.55,
      100,
      1e2,
      TRANSACTION_AMOUNT_MAX,
    ]) {
      const { errors } = await validateDto({ ...payload, amount });
      expect(errors).toHaveLength(0);
    }
  });

  it('rejects tiny exponential amounts cleanly without throwing', async () => {
    for (const amount of [1e-7, 2e-7, 1e-8, 1.5e-7, 1.1e-7, 0.001]) {
      const { fields } = await validateDto({ ...payload, amount });
      expect(fields).toContainEqual({
        field: 'amount',
        message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
      });
    }
  });

  it('rejects non-finite numeric amounts cleanly', async () => {
    for (const amount of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const { fields } = await validateDto({ ...payload, amount });
      expect(fields).toContainEqual({
        field: 'amount',
        message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
      });
    }
  });

  it('rejects a missing or invalid description', async () => {
    const { description: _description, ...withoutDescription } = payload;

    const missing = await validateDto(withoutDescription);
    expect(missing.fields).toContainEqual({
      field: 'description',
      message: 'Description must be a string',
    });
    expect(missing.fields).toContainEqual({
      field: 'description',
      message: 'Description must not be empty',
    });

    const empty = await validateDto({ ...payload, description: '' });
    expect(empty.fields).toContainEqual({
      field: 'description',
      message: 'Description must not be empty',
    });

    const whitespace = await validateDto({ ...payload, description: '   ' });
    expect(whitespace.fields).toContainEqual({
      field: 'description',
      message: 'Description must not be empty',
    });

    const tooLong = await validateDto({
      ...payload,
      description: 'a'.repeat(TRANSACTION_DESCRIPTION_MAX_LENGTH + 1),
    });
    expect(tooLong.fields).toContainEqual({
      field: 'description',
      message: `Description must not exceed ${TRANSACTION_DESCRIPTION_MAX_LENGTH} characters`,
    });

    const maxLength = await validateDto({
      ...payload,
      description: 'a'.repeat(TRANSACTION_DESCRIPTION_MAX_LENGTH),
    });
    expect(maxLength.errors).toHaveLength(0);

    const nonString = await validateDto({ ...payload, description: 123 });
    expect(nonString.fields).toContainEqual({
      field: 'description',
      message: 'Description must be a string',
    });
  });

  it('rejects non-positive, non-numeric, over-precision and out-of-range amounts', async () => {
    const { amount: _amount, ...withoutAmount } = payload;

    const missing = await validateDto(withoutAmount);
    expect(missing.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be a number with at most 2 decimal places',
    });

    const zero = await validateDto({ ...payload, amount: 0 });
    expect(zero.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be greater than 0',
    });

    const negative = await validateDto({ ...payload, amount: -5 });
    expect(negative.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be greater than 0',
    });

    const tooPrecise = await validateDto({ ...payload, amount: 10.555 });
    expect(tooPrecise.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be a number with at most 2 decimal places',
    });

    const numericString = await validateDto({ ...payload, amount: '10.50' });
    expect(numericString.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be a number with at most 2 decimal places',
    });

    const tooLarge = await validateDto({
      ...payload,
      amount: TRANSACTION_AMOUNT_MAX + 0.01,
    });
    expect(tooLarge.fields).toContainEqual({
      field: 'amount',
      message: `Amount must not exceed ${TRANSACTION_AMOUNT_MAX}`,
    });

    const nonNumeric = await validateDto({ ...payload, amount: 'abc' });
    expect(nonNumeric.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be a number with at most 2 decimal places',
    });
  });

  it('rejects a missing or invalid type', async () => {
    const { type: _type, ...withoutType } = payload;

    const missing = await validateDto(withoutType);
    expect(missing.fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });

    const invalid = await validateDto({ ...payload, type: 'TRANSFER' });
    expect(invalid.fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });
  });

  it('rejects missing, malformed or impossible transaction dates', async () => {
    const { transactionDate: _date, ...withoutDate } = payload;

    const missing = await validateDto(withoutDate);
    expect(missing.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });

    const malformed = await validateDto({
      ...payload,
      transactionDate: '17-12-2026',
    });
    expect(malformed.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });

    const datetime = await validateDto({
      ...payload,
      transactionDate: '2026-12-17T10:30:00.000Z',
    });
    expect(datetime.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });

    const impossibleDate = await validateDto({
      ...payload,
      transactionDate: '2026-02-30',
    });
    expect(impossibleDate.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_INVALID_MESSAGE,
    });

    const leapYear = await validateDto({
      ...payload,
      transactionDate: '2024-02-29',
    });
    expect(leapYear.errors).toHaveLength(0);

    const nonString = await validateDto({
      ...payload,
      transactionDate: 20261217,
    });
    expect(nonString.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });
  });

  it('rejects an invalid categoryId', async () => {
    for (const invalid of ['not-a-uuid', '', 123, true]) {
      const { fields } = await validateDto({
        ...payload,
        categoryId: invalid,
      });
      expect(fields).toContainEqual({
        field: 'categoryId',
        message: CATEGORY_ID_INVALID_MESSAGE,
      });
    }
  });

  it('rejects unexpected properties such as userId', async () => {
    const { fields } = await validateDto({
      ...payload,
      userId: 'someone-else',
    });

    expect(fields).toContainEqual({
      field: 'userId',
      message: 'property userId should not exist',
    });
  });
});

describe('shared create-transaction validation helpers', () => {
  const payload = {
    description: 'Lunch with the team',
    amount: 25.5,
    type: TransactionType.EXPENSE,
    transactionDate: '2026-12-17',
  };

  it('returns the transformed DTO and field errors without throwing', async () => {
    const { dto, errors } = await validateCreateTransactionInput({
      ...payload,
      description: '  Trimmed  ',
      amount: 0,
      userId: 'someone-else',
    });

    expect(dto).toBeInstanceOf(CreateTransactionDto);
    expect(dto.description).toBe('Trimmed');
    expect(errors).toEqual(
      expect.arrayContaining([
        {
          field: 'amount',
          message: 'Amount must be greater than 0',
        },
        {
          field: 'userId',
          message: 'property userId should not exist',
        },
      ]),
    );
  });

  it('throws the standard single-create 400 shape', async () => {
    const error = await parseCreateTransactionInput({
      ...payload,
      amount: 0,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toEqual({
      message: 'Validation failed',
      errors: [
        { field: 'amount', message: 'Amount must be greater than 0' },
      ],
    });
  });
});
