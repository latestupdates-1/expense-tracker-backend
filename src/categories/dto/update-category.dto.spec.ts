import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import { UpdateCategoryDto } from './update-category.dto.js';

describe('UpdateCategoryDto', () => {
  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(UpdateCategoryDto, input);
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
    const nameOnly = await validateDto({ name: 'Groceries' });
    expect(nameOnly.errors).toHaveLength(0);

    const descriptionOnly = await validateDto({ description: 'Updated' });
    expect(descriptionOnly.errors).toHaveLength(0);

    const typeOnly = await validateDto({ type: TransactionType.INCOME });
    expect(typeOnly.errors).toHaveLength(0);
  });

  it('accepts all fields together and trims strings', async () => {
    const { dto, errors } = await validateDto({
      name: '  Groceries  ',
      description: '  Updated description  ',
      type: TransactionType.EXPENSE,
    });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Groceries');
    expect(dto.description).toBe('Updated description');
    expect(dto.type).toBe(TransactionType.EXPENSE);
  });

  it('rejects an empty update', async () => {
    const { fields } = await validateDto({});

    expect(fields).toContainEqual({
      field: 'name',
      message: 'At least one field must be provided',
    });
  });

  it('rejects invalid values when fields are supplied', async () => {
    const shortName = await validateDto({ name: ' A ' });
    expect(shortName.fields).toContainEqual({
      field: 'name',
      message: 'Name must be at least 2 characters long',
    });

    const invalidType = await validateDto({ type: 'TRANSFER' });
    expect(invalidType.fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });

    const longDescription = await validateDto({
      description: 'a'.repeat(501),
    });
    expect(longDescription.fields).toContainEqual({
      field: 'description',
      message: 'Description must not exceed 500 characters',
    });
  });

  it('rejects null for type but accepts null to clear description', async () => {
    const nullType = await validateDto({ type: null });
    expect(nullType.fields).toContainEqual({
      field: 'type',
      message: 'Type must be one of: INCOME, EXPENSE',
    });

    const nullName = await validateDto({ name: null });
    expect(nullName.fields).toContainEqual({
      field: 'name',
      message: 'Name must be a string',
    });

    const nullDescription = await validateDto({ description: null });
    expect(nullDescription.errors).toHaveLength(0);
    expect(nullDescription.dto.description).toBeNull();
  });

  it('rejects unexpected properties', async () => {
    const { fields } = await validateDto({
      name: 'Groceries',
      userId: 'someone-else',
    });

    expect(fields).toContainEqual({
      field: 'userId',
      message: 'property userId should not exist',
    });
  });
});
