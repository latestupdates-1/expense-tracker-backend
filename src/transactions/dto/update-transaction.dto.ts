import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';
import {
  CATEGORY_ID_INVALID_MESSAGE,
  TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
  TRANSACTION_AMOUNT_MAX,
  TRANSACTION_AMOUNT_MIN,
  TRANSACTION_DATE_FORMAT_MESSAGE,
  TRANSACTION_DATE_INVALID_MESSAGE,
  TRANSACTION_DATE_PATTERN,
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  TRANSACTION_DESCRIPTION_MIN_LENGTH,
  TransactionAmountDecimalPlacesConstraint,
} from './create-transaction.dto.js';
import { trimString } from './transformers.js';

/** Requires at least one field so an empty update is rejected instead of ignored. */
@ValidatorConstraint({ name: 'atLeastOneTransactionField', async: false })
export class AtLeastOneTransactionFieldConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as UpdateTransactionDto;
    return (
      dto.description !== undefined ||
      dto.amount !== undefined ||
      dto.type !== undefined ||
      dto.transactionDate !== undefined ||
      dto.categoryId !== undefined
    );
  }

  defaultMessage(): string {
    return 'At least one field must be provided';
  }
}

// Nullable (non-null) columns use `validateIf` instead of `@IsOptional()` so a
// supplied null is validated and rejected rather than skipped as if omitted.
const validateDescriptionWhenDefined = (dto: UpdateTransactionDto): boolean =>
  dto.description !== undefined;

const validateAmountWhenDefined = (dto: UpdateTransactionDto): boolean =>
  dto.amount !== undefined;

const validateTypeWhenDefined = (dto: UpdateTransactionDto): boolean =>
  dto.type !== undefined;

const validateDateWhenDefined = (dto: UpdateTransactionDto): boolean =>
  dto.transactionDate !== undefined;

export class UpdateTransactionDto {
  @ApiPropertyOptional({
    description: 'Transaction description (surrounding whitespace is trimmed)',
    example: 'Lunch with the team',
    minLength: TRANSACTION_DESCRIPTION_MIN_LENGTH,
    maxLength: TRANSACTION_DESCRIPTION_MAX_LENGTH,
  })
  @Validate(AtLeastOneTransactionFieldConstraint)
  @Transform(trimString)
  @IsString({
    message: 'Description must be a string',
    validateIf: validateDescriptionWhenDefined,
  })
  @IsNotEmpty({
    message: 'Description must not be empty',
    validateIf: validateDescriptionWhenDefined,
  })
  @MaxLength(TRANSACTION_DESCRIPTION_MAX_LENGTH, {
    message: `Description must not exceed ${TRANSACTION_DESCRIPTION_MAX_LENGTH} characters`,
    validateIf: validateDescriptionWhenDefined,
  })
  description?: string;

  @ApiPropertyOptional({
    description:
      'Positive transaction amount with at most 2 decimal places (DECIMAL(12, 2))',
    example: 25.5,
    type: Number,
    minimum: TRANSACTION_AMOUNT_MIN,
    maximum: TRANSACTION_AMOUNT_MAX,
    multipleOf: 0.01,
  })
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    {
      message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
      validateIf: validateAmountWhenDefined,
    },
  )
  @Validate(TransactionAmountDecimalPlacesConstraint, {
    validateIf: validateAmountWhenDefined,
  })
  @IsPositive({
    message: 'Amount must be greater than 0',
    validateIf: validateAmountWhenDefined,
  })
  @Max(TRANSACTION_AMOUNT_MAX, {
    message: `Amount must not exceed ${TRANSACTION_AMOUNT_MAX}`,
    validateIf: validateAmountWhenDefined,
  })
  amount?: number;

  @ApiPropertyOptional({
    description: 'Transaction type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  @IsEnum(TransactionType, {
    message: 'Type must be one of: INCOME, EXPENSE',
    validateIf: validateTypeWhenDefined,
  })
  type?: TransactionType;

  @ApiPropertyOptional({
    description:
      'Transaction date as a date-only string in YYYY-MM-DD format (DATE column)',
    example: '2026-12-17',
    type: String,
    format: 'date',
  })
  @Matches(TRANSACTION_DATE_PATTERN, {
    message: TRANSACTION_DATE_FORMAT_MESSAGE,
    validateIf: validateDateWhenDefined,
  })
  @IsDateString(
    { strict: true },
    {
      message: TRANSACTION_DATE_INVALID_MESSAGE,
      validateIf: validateDateWhenDefined,
    },
  )
  transactionDate?: string;

  @ApiPropertyOptional({
    description:
      'Category ID (UUID). Must belong to the authenticated user and have the same type as the transaction. Send null to remove the category link.',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    type: String,
    format: 'uuid',
    nullable: true,
  })
  @IsOptional()
  @IsUUID(undefined, { message: CATEGORY_ID_INVALID_MESSAGE })
  categoryId?: string | null;
}
