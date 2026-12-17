import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import {
  CATEGORY_ID_INVALID_MESSAGE,
  TRANSACTION_DATE_FORMAT_MESSAGE,
  TRANSACTION_DATE_INVALID_MESSAGE,
  TRANSACTION_DATE_PATTERN,
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
} from './create-transaction.dto.js';
import { trimString } from './transformers.js';

export const TRANSACTION_LIST_DEFAULT_PAGE = 1;
export const TRANSACTION_LIST_DEFAULT_LIMIT = 20;
export const TRANSACTION_LIST_MAX_LIMIT = 100;
export const TRANSACTION_SORT_FIELDS = [
  'transactionDate',
  'createdAt',
] as const;
export const TRANSACTION_SORT_ORDERS = ['asc', 'desc'] as const;
export type TransactionSortBy = (typeof TRANSACTION_SORT_FIELDS)[number];
export type TransactionSortOrder = (typeof TRANSACTION_SORT_ORDERS)[number];
export const TRANSACTION_DEFAULT_SORT_BY: TransactionSortBy = 'transactionDate';
export const TRANSACTION_DEFAULT_SORT_ORDER: TransactionSortOrder = 'desc';
export const TRANSACTION_SEARCH_MAX_LENGTH = TRANSACTION_DESCRIPTION_MAX_LENGTH;
export const TRANSACTION_DATE_RANGE_MESSAGE =
  'Start date must not be after end date';

/** Rejects a date range whose inclusive start falls after its end. */
@ValidatorConstraint({ name: 'transactionDateRange', async: false })
export class TransactionDateRangeConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as FindTransactionsQueryDto;
    if (
      dto.startDate === undefined ||
      dto.endDate === undefined ||
      !TRANSACTION_DATE_PATTERN.test(dto.startDate) ||
      !TRANSACTION_DATE_PATTERN.test(dto.endDate)
    ) {
      return true;
    }
    // Both values use YYYY-MM-DD, so lexical comparison is chronological.
    return dto.startDate <= dto.endDate;
  }

  defaultMessage(): string {
    return TRANSACTION_DATE_RANGE_MESSAGE;
  }
}

export class FindTransactionsQueryDto {
  @ApiPropertyOptional({
    description: 'Return only transactions of this type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  @IsOptional()
  @IsEnum(TransactionType, {
    message: 'Type must be one of: INCOME, EXPENSE',
  })
  type?: TransactionType;

  @ApiPropertyOptional({
    description:
      'Return only transactions linked to this category. The category must be a valid UUID; a category that does not exist or belongs to another user matches no transactions.',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    type: String,
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID(undefined, { message: CATEGORY_ID_INVALID_MESSAGE })
  categoryId?: string;

  @ApiPropertyOptional({
    description:
      'Inclusive start of the transaction date range in YYYY-MM-DD format',
    example: '2026-12-01',
    type: String,
    format: 'date',
  })
  @IsOptional()
  @Matches(TRANSACTION_DATE_PATTERN, {
    message: TRANSACTION_DATE_FORMAT_MESSAGE,
  })
  @IsDateString({ strict: true }, { message: TRANSACTION_DATE_INVALID_MESSAGE })
  startDate?: string;

  @ApiPropertyOptional({
    description:
      'Inclusive end of the transaction date range in YYYY-MM-DD format. Must not be earlier than startDate when both are supplied.',
    example: '2026-12-31',
    type: String,
    format: 'date',
  })
  @IsOptional()
  @Matches(TRANSACTION_DATE_PATTERN, {
    message: TRANSACTION_DATE_FORMAT_MESSAGE,
  })
  @IsDateString({ strict: true }, { message: TRANSACTION_DATE_INVALID_MESSAGE })
  @Validate(TransactionDateRangeConstraint)
  endDate?: string;

  @ApiPropertyOptional({
    description:
      'Case-insensitive literal substring matched against the transaction description (surrounding whitespace is trimmed; blank searches are ignored; % and _ are matched literally)',
    example: 'lunch',
    type: String,
    maxLength: TRANSACTION_SEARCH_MAX_LENGTH,
  })
  @Transform(trimString)
  @IsOptional()
  @IsString({ message: 'Search must be a string' })
  @MaxLength(TRANSACTION_SEARCH_MAX_LENGTH, {
    message: `Search must not exceed ${TRANSACTION_SEARCH_MAX_LENGTH} characters`,
  })
  search?: string;

  @ApiPropertyOptional({
    description: 'Page number (1-based)',
    example: TRANSACTION_LIST_DEFAULT_PAGE,
    type: Number,
    minimum: 1,
    default: TRANSACTION_LIST_DEFAULT_PAGE,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Page must be an integer' })
  @Min(1, { message: 'Page must be at least 1' })
  page?: number;

  @ApiPropertyOptional({
    description: `Number of transactions per page (maximum ${TRANSACTION_LIST_MAX_LIMIT})`,
    example: TRANSACTION_LIST_DEFAULT_LIMIT,
    type: Number,
    minimum: 1,
    maximum: TRANSACTION_LIST_MAX_LIMIT,
    default: TRANSACTION_LIST_DEFAULT_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit must be an integer' })
  @Min(1, { message: 'Limit must be at least 1' })
  @Max(TRANSACTION_LIST_MAX_LIMIT, {
    message: `Limit must not exceed ${TRANSACTION_LIST_MAX_LIMIT}`,
  })
  limit?: number;

  @ApiPropertyOptional({
    description: 'Field used to order the transactions',
    enum: TRANSACTION_SORT_FIELDS,
    example: TRANSACTION_DEFAULT_SORT_BY,
    default: TRANSACTION_DEFAULT_SORT_BY,
    type: String,
  })
  @IsOptional()
  @IsIn(TRANSACTION_SORT_FIELDS, {
    message: 'Sort by must be one of: transactionDate, createdAt',
  })
  sortBy?: TransactionSortBy;

  @ApiPropertyOptional({
    description: 'Sort direction',
    enum: TRANSACTION_SORT_ORDERS,
    example: TRANSACTION_DEFAULT_SORT_ORDER,
    default: TRANSACTION_DEFAULT_SORT_ORDER,
    type: String,
  })
  @IsOptional()
  @IsIn(TRANSACTION_SORT_ORDERS, {
    message: 'Sort order must be one of: asc, desc',
  })
  sortOrder?: TransactionSortOrder;
}
