import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import {
  CATEGORY_ID_INVALID_MESSAGE,
  TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
  TRANSACTION_AMOUNT_MAX,
  TRANSACTION_DATE_FORMAT_MESSAGE,
  TRANSACTION_DATE_INVALID_MESSAGE,
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
} from './create-transaction.dto.js';
import { UpdateTransactionDto } from './update-transaction.dto.js';

describe('UpdateTransactionDto', () => {
  const categoryId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';

  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(UpdateTransactionDto, input);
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

  it('accepts a single field in each update', async () => {
    const instances: Array<Record<string, unknown>> = [
      { description: 'Updated description' },
      { amount: 40 },
      { amount: 0.01 },
      { type: TransactionType.INCOME },
      { transactionDate: '2026-12-18' },
      { categoryId },
      { categoryId: null },
    ];

    for (const input of instances) {
      const { errors } = await validateDto(input);
      expect(errors).toHaveLength(0);
    }
  });

  it('accepts all fields together and trims description', async () => {
    const { dto, errors } = await validateDto({
      description: '  Updated description  ',
      amount: 99.99,
      type: TransactionType.INCOME,
      transactionDate: '2026-12-31',
      categoryId,
    });

    expect(errors).toHaveLength(0);
    expect(dto.description).toBe('Updated description');
    expect(dto.amount).toBe(99.99);
    expect(dto.type).toBe(TransactionType.INCOME);
    expect(dto.transactionDate).toBe('2026-12-31');
    expect(dto.categoryId).toBe(categoryId);
  });

  it('rejects an empty update', async () => {
    const { fields } = await validateDto({});

    expect(fields).toContainEqual({
      field: 'description',
      message: 'At least one field must be provided',
    });
  });

  it('rejects null for required columns while allowing it for categoryId', async () => {
    const nullDescription = await validateDto({ description: null });
    expect(nullDescription.fields).toContainEqual({
      field: 'description',
      message: 'Description must be a string',
    });

    const nullAmount = await validateDto({ amount: null });
    expect(nullAmount.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be a number with at most 2 decimal places',
    });

    const nullType = await validateDto({ type: null });
    expect(nullType.fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });

    const nullDate = await validateDto({ transactionDate: null });
    expect(nullDate.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });

    const nullCategory = await validateDto({ categoryId: null });
    expect(nullCategory.errors).toHaveLength(0);
    expect(nullCategory.dto.categoryId).toBeNull();
  });

  it('rejects invalid values when fields are supplied', async () => {
    const emptyDescription = await validateDto({ description: '   ' });
    expect(emptyDescription.fields).toContainEqual({
      field: 'description',
      message: 'Description must not be empty',
    });

    const longDescription = await validateDto({
      description: 'a'.repeat(TRANSACTION_DESCRIPTION_MAX_LENGTH + 1),
    });
    expect(longDescription.fields).toContainEqual({
      field: 'description',
      message: `Description must not exceed ${TRANSACTION_DESCRIPTION_MAX_LENGTH} characters`,
    });

    const zeroAmount = await validateDto({ amount: 0 });
    expect(zeroAmount.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be greater than 0',
    });

    const tooPrecise = await validateDto({ amount: 1.234 });
    expect(tooPrecise.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be a number with at most 2 decimal places',
    });

    const tooLarge = await validateDto({
      amount: TRANSACTION_AMOUNT_MAX + 1,
    });
    expect(tooLarge.fields).toContainEqual({
      field: 'amount',
      message: `Amount must not exceed ${TRANSACTION_AMOUNT_MAX}`,
    });

    const invalidType = await validateDto({ type: 'TRANSFER' });
    expect(invalidType.fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });

    const malformedDate = await validateDto({ transactionDate: '12/17/2026' });
    expect(malformedDate.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_FORMAT_MESSAGE,
    });

    const impossibleDate = await validateDto({ transactionDate: '2026-02-30' });
    expect(impossibleDate.fields).toContainEqual({
      field: 'transactionDate',
      message: TRANSACTION_DATE_INVALID_MESSAGE,
    });

    const invalidCategory = await validateDto({ categoryId: 'not-a-uuid' });
    expect(invalidCategory.fields).toContainEqual({
      field: 'categoryId',
      message: CATEGORY_ID_INVALID_MESSAGE,
    });
  });

  it('rejects tiny exponential, negative and non-finite amounts cleanly', async () => {
    for (const amount of [1e-7, 2e-7, 1e-8, 1.5e-7, 0.001]) {
      const { fields } = await validateDto({ amount });
      expect(fields).toContainEqual({
        field: 'amount',
        message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
      });
    }

    const negative = await validateDto({ amount: -5 });
    expect(negative.fields).toContainEqual({
      field: 'amount',
      message: 'Amount must be greater than 0',
    });

    for (const amount of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const { fields } = await validateDto({ amount });
      expect(fields).toContainEqual({
        field: 'amount',
        message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
      });
    }
  });

  it('rejects unexpected properties such as userId', async () => {
    const { fields } = await validateDto({
      description: 'Updated description',
      userId: 'someone-else',
    });

    expect(fields).toContainEqual({
      field: 'userId',
      message: 'property userId should not exist',
    });
  });
});
