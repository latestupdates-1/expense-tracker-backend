import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { plainToInstance, Transform } from 'class-transformer';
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
  validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import {
  flattenValidationErrors,
  validationExceptionFromFieldErrors,
  type ApiFieldError,
} from '../../common/validation/validation.config.js';
import { TransactionType } from '../../generated/prisma/client.js';
import { trimString } from './transformers.js';

// Mirrors the Prisma schema: description VARCHAR(255), amount DECIMAL(12, 2)
// and transactionDate DATE.
export const TRANSACTION_DESCRIPTION_MIN_LENGTH = 1;
export const TRANSACTION_DESCRIPTION_MAX_LENGTH = 255;
export const TRANSACTION_AMOUNT_MAX = 9999999999.99;
export const TRANSACTION_AMOUNT_MIN = 0.01;
export const TRANSACTION_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const TRANSACTION_DATE_FORMAT_MESSAGE =
  'Transaction date must use the YYYY-MM-DD format';
export const TRANSACTION_DATE_INVALID_MESSAGE =
  'Transaction date must be a valid calendar date';
export const CATEGORY_ID_INVALID_MESSAGE = 'Category ID must be a valid UUID';
export const TRANSACTION_AMOUNT_DECIMAL_MESSAGE =
  'Amount must be a number with at most 2 decimal places';

/**
 * Checks decimal precision using the number's shortest decimal representation
 * and exponent notation instead of floating-point arithmetic. class-validator's
 * built-in `maxDecimalPlaces` throws on small exponential values such as 1e-7,
 * which would turn an invalid amount into a 500 response.
 */
@ValidatorConstraint({ name: 'transactionAmountDecimalPlaces', async: false })
export class TransactionAmountDecimalPlacesConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      // Leave non-number and non-finite values to the other validators so the
      // same error message is produced without throwing.
      return true;
    }

    const [mantissa, exponentPart] = value.toString().toLowerCase().split('e');
    const exponent = exponentPart ? Number(exponentPart) : 0;
    const fractionDigits = mantissa.split('.')[1]?.length ?? 0;
    // Only fractional digits that survive applying the exponent count.
    const decimalPlaces = Math.max(0, fractionDigits - exponent);
    return decimalPlaces <= 2;
  }

  defaultMessage(): string {
    return TRANSACTION_AMOUNT_DECIMAL_MESSAGE;
  }
}

export class CreateTransactionDto {
  @ApiProperty({
    description: 'Transaction description (surrounding whitespace is trimmed)',
    example: 'Lunch with the team',
    minLength: TRANSACTION_DESCRIPTION_MIN_LENGTH,
    maxLength: TRANSACTION_DESCRIPTION_MAX_LENGTH,
  })
  @Transform(trimString)
  @IsString({ message: 'Description must be a string' })
  @IsNotEmpty({ message: 'Description must not be empty' })
  @MaxLength(TRANSACTION_DESCRIPTION_MAX_LENGTH, {
    message: `Description must not exceed ${TRANSACTION_DESCRIPTION_MAX_LENGTH} characters`,
  })
  description: string;

  @ApiProperty({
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
    { message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE },
  )
  @Validate(TransactionAmountDecimalPlacesConstraint)
  @IsPositive({ message: 'Amount must be greater than 0' })
  @Max(TRANSACTION_AMOUNT_MAX, {
    message: `Amount must not exceed ${TRANSACTION_AMOUNT_MAX}`,
  })
  amount: number;

  @ApiProperty({
    description: 'Transaction type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  @IsEnum(TransactionType, {
    message: 'Type must be one of: INCOME, EXPENSE',
  })
  type: TransactionType;

  @ApiProperty({
    description:
      'Transaction date as a date-only string in YYYY-MM-DD format (DATE column)',
    example: '2026-12-17',
    type: String,
    format: 'date',
  })
  @Matches(TRANSACTION_DATE_PATTERN, {
    message: TRANSACTION_DATE_FORMAT_MESSAGE,
  })
  @IsDateString({ strict: true }, { message: TRANSACTION_DATE_INVALID_MESSAGE })
  transactionDate: string;

  @ApiPropertyOptional({
    description:
      'Optional category ID (UUID). Omit or send null for an uncategorized transaction. The category must belong to the authenticated user and have the same type as the transaction.',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    type: String,
    format: 'uuid',
    nullable: true,
  })
  @IsOptional()
  @IsUUID(undefined, { message: CATEGORY_ID_INVALID_MESSAGE })
  categoryId?: string | null;
}

export interface CreateTransactionValidationResult {
  dto: CreateTransactionDto;
  errors: ApiFieldError[];
}

/**
 * Validates a raw transaction payload with the exact rules and validation
 * options used by the single-create endpoint. Returns the transformed DTO and
 * any field errors so callers can throw (single create) or collect them
 * (bulk create) without duplicating the rules.
 */
export async function validateCreateTransactionInput(
  input: unknown,
): Promise<CreateTransactionValidationResult> {
  const dto = plainToInstance(CreateTransactionDto, input);
  const validationErrors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  return { dto, errors: flattenValidationErrors(validationErrors) };
}

/** Validates a single-create payload and throws the standard 400 on failure. */
export async function parseCreateTransactionInput(
  input: unknown,
): Promise<CreateTransactionDto> {
  const { dto, errors } = await validateCreateTransactionInput(input);

  if (errors.length > 0) {
    throw validationExceptionFromFieldErrors(errors);
  }

  return dto;
}
