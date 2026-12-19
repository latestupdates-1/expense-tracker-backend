import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsOptional,
  Matches,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export const CATEGORY_SPENDING_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const CATEGORY_SPENDING_DATE_FORMAT_MESSAGE =
  'Date must use the YYYY-MM-DD format';
export const CATEGORY_SPENDING_DATE_INVALID_MESSAGE =
  'Date must be a valid calendar date';
export const CATEGORY_SPENDING_DATE_RANGE_MESSAGE =
  'Start date must not be after end date';

/** Rejects a date range whose inclusive start falls after its end. */
@ValidatorConstraint({ name: 'categorySpendingDateRange', async: false })
export class CategorySpendingDateRangeConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as CategorySpendingQueryDto;
    if (
      dto.startDate === undefined ||
      dto.endDate === undefined ||
      !CATEGORY_SPENDING_DATE_PATTERN.test(dto.startDate) ||
      !CATEGORY_SPENDING_DATE_PATTERN.test(dto.endDate)
    ) {
      return true;
    }
    // Both values use YYYY-MM-DD, so lexical comparison is chronological.
    return dto.startDate <= dto.endDate;
  }

  defaultMessage(): string {
    return CATEGORY_SPENDING_DATE_RANGE_MESSAGE;
  }
}

export class CategorySpendingQueryDto {
  @ApiPropertyOptional({
    description:
      'Inclusive start date of the expense date range in YYYY-MM-DD format (UTC). Defaults to no lower bound.',
    example: '2026-01-01',
    type: String,
    format: 'date',
  })
  @IsOptional()
  @Matches(CATEGORY_SPENDING_DATE_PATTERN, {
    message: CATEGORY_SPENDING_DATE_FORMAT_MESSAGE,
  })
  @IsDateString(
    { strict: true },
    { message: CATEGORY_SPENDING_DATE_INVALID_MESSAGE },
  )
  startDate?: string;

  @ApiPropertyOptional({
    description:
      'Inclusive end date of the expense date range in YYYY-MM-DD format (UTC). Defaults to no upper bound. Must not be earlier than startDate when both are supplied.',
    example: '2026-12-31',
    type: String,
    format: 'date',
  })
  @IsOptional()
  @Matches(CATEGORY_SPENDING_DATE_PATTERN, {
    message: CATEGORY_SPENDING_DATE_FORMAT_MESSAGE,
  })
  @IsDateString(
    { strict: true },
    { message: CATEGORY_SPENDING_DATE_INVALID_MESSAGE },
  )
  @Validate(CategorySpendingDateRangeConstraint)
  endDate?: string;
}
