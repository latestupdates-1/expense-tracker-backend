import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import { trimString } from './transformers.js';

export const CATEGORY_NAME_MIN_LENGTH = 2;
export const CATEGORY_NAME_MAX_LENGTH = 100;
export const CATEGORY_DESCRIPTION_MAX_LENGTH = 500;

export class CreateCategoryDto {
  @ApiProperty({
    description: 'Category name (surrounding whitespace is trimmed)',
    example: 'Groceries',
    minLength: CATEGORY_NAME_MIN_LENGTH,
    maxLength: CATEGORY_NAME_MAX_LENGTH,
  })
  @Transform(trimString)
  @IsString({ message: 'Name must be a string' })
  @MinLength(CATEGORY_NAME_MIN_LENGTH, {
    message: `Name must be at least ${CATEGORY_NAME_MIN_LENGTH} characters long`,
  })
  @MaxLength(CATEGORY_NAME_MAX_LENGTH, {
    message: `Name must not exceed ${CATEGORY_NAME_MAX_LENGTH} characters`,
  })
  name: string;

  @ApiPropertyOptional({
    description:
      'Optional category description (surrounding whitespace is trimmed)',
    example: 'Weekly grocery shopping',
    maxLength: CATEGORY_DESCRIPTION_MAX_LENGTH,
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Description must be a string' })
  @MaxLength(CATEGORY_DESCRIPTION_MAX_LENGTH, {
    message: `Description must not exceed ${CATEGORY_DESCRIPTION_MAX_LENGTH} characters`,
  })
  description?: string;

  @ApiProperty({
    description: 'Category type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  @IsEnum(TransactionType, {
    message: 'Type must be one of: INCOME, EXPENSE',
  })
  type: TransactionType;
}
