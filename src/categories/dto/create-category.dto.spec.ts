import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import { CreateCategoryDto } from './create-category.dto.js';

describe('CreateCategoryDto', () => {
  const payload = {
    name: 'Groceries',
    description: 'Weekly grocery shopping',
    type: TransactionType.EXPENSE,
  };

  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(CreateCategoryDto, input);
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

  it('accepts a valid category', async () => {
    const { errors } = await validateDto(payload);

    expect(errors).toHaveLength(0);
  });

  it('trims name and description', async () => {
    const { dto, errors } = await validateDto({
      name: '  Groceries  ',
      description: '  Weekly grocery shopping  ',
      type: TransactionType.EXPENSE,
    });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Groceries');
    expect(dto.description).toBe('Weekly grocery shopping');
  });

  it('allows the description to be omitted', async () => {
    const { dto, errors } = await validateDto({
      name: 'Salary',
      type: TransactionType.INCOME,
    });

    expect(errors).toHaveLength(0);
    expect(dto.description).toBeUndefined();
  });

  it('rejects a missing or invalid name', async () => {
    const missing = await validateDto({
      type: TransactionType.EXPENSE,
    });
    expect(missing.fields).toContainEqual({
      field: 'name',
      message: 'Name must be a string',
    });

    const tooShort = await validateDto({ ...payload, name: ' A ' });
    expect(tooShort.fields).toContainEqual({
      field: 'name',
      message: 'Name must be at least 2 characters long',
    });

    const tooLong = await validateDto({ ...payload, name: 'a'.repeat(101) });
    expect(tooLong.fields).toContainEqual({
      field: 'name',
      message: 'Name must not exceed 100 characters',
    });

    const nonString = await validateDto({ ...payload, name: 123 });
    expect(nonString.fields).toContainEqual({
      field: 'name',
      message: 'Name must be a string',
    });
  });

  it('rejects a missing or invalid type', async () => {
    const missing = await validateDto({
      name: payload.name,
      description: payload.description,
    });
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

  it('rejects an oversized or non-string description', async () => {
    const tooLong = await validateDto({
      ...payload,
      description: 'a'.repeat(501),
    });
    expect(tooLong.fields).toContainEqual({
      field: 'description',
      message: 'Description must not exceed 500 characters',
    });

    const nonString = await validateDto({ ...payload, description: 123 });
    expect(nonString.fields).toContainEqual({
      field: 'description',
      message: 'Description must be a string',
    });
  });

  it('rejects unexpected properties', async () => {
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
