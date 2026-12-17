import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import {
  CATEGORY_DESCRIPTION_MAX_LENGTH,
  CATEGORY_NAME_MAX_LENGTH,
  CATEGORY_NAME_MIN_LENGTH,
} from './create-category.dto.js';
import { trimString } from './transformers.js';

/** Requires at least one field so an empty update is rejected instead of ignored. */
@ValidatorConstraint({ name: 'atLeastOneCategoryField', async: false })
export class AtLeastOneCategoryFieldConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as UpdateCategoryDto;
    return (
      dto.name !== undefined ||
      dto.description !== undefined ||
      dto.type !== undefined
    );
  }

  defaultMessage(): string {
    return 'At least one field must be provided';
  }
}

const validateWhenDefined = (dto: UpdateCategoryDto): boolean =>
  dto.name !== undefined;

const validateTypeWhenDefined = (dto: UpdateCategoryDto): boolean =>
  dto.type !== undefined;

export class UpdateCategoryDto {
  @ApiPropertyOptional({
    description: 'Category name (surrounding whitespace is trimmed)',
    example: 'Groceries',
    minLength: CATEGORY_NAME_MIN_LENGTH,
    maxLength: CATEGORY_NAME_MAX_LENGTH,
  })
  @Validate(AtLeastOneCategoryFieldConstraint)
  @Transform(trimString)
  @IsString({
    message: 'Name must be a string',
    validateIf: validateWhenDefined,
  })
  @MinLength(CATEGORY_NAME_MIN_LENGTH, {
    message: `Name must be at least ${CATEGORY_NAME_MIN_LENGTH} characters long`,
    validateIf: validateWhenDefined,
  })
  @MaxLength(CATEGORY_NAME_MAX_LENGTH, {
    message: `Name must not exceed ${CATEGORY_NAME_MAX_LENGTH} characters`,
    validateIf: validateWhenDefined,
  })
  name?: string;

  @ApiPropertyOptional({
    description:
      'Optional category description (surrounding whitespace is trimmed). Send null or a blank string to clear it.',
    example: 'Weekly grocery shopping',
    maxLength: CATEGORY_DESCRIPTION_MAX_LENGTH,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Description must be a string' })
  @MaxLength(CATEGORY_DESCRIPTION_MAX_LENGTH, {
    message: `Description must not exceed ${CATEGORY_DESCRIPTION_MAX_LENGTH} characters`,
  })
  description?: string | null;

  @ApiPropertyOptional({
    description: 'Category type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  // Deliberately not `@IsOptional()`: null is not a valid update value and must
  // be rejected rather than skipped as if the field were omitted.
  @IsEnum(TransactionType, {
    message: 'Type must be one of: INCOME, EXPENSE',
    validateIf: validateTypeWhenDefined,
  })
  type?: TransactionType;
}
