import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateBy,
  type ValidationOptions,
} from 'class-validator';
import { IsSupportedCurrency } from '../../users/dto/preference-validators.js';

export const REPORT_TYPES = ['monthly', 'yearly'] as const;
export const REPORT_FORMATS = ['pdf', 'csv'] as const;
export const REPORT_CSV_KINDS = [
  'transactions',
  'summary',
  'categories',
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export type ReportCsvKind = (typeof REPORT_CSV_KINDS)[number];

export const REPORT_MIN_YEAR = 1970;
export const REPORT_MAX_YEAR = 2100;
export const REPORT_MIN_MONTH = 1;
export const REPORT_MAX_MONTH = 12;

function isIanaTimeZone(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    /^[+-]/.test(value)
  ) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function IsIanaTimeZone(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isIanaTimeZone',
      validator: {
        validate: (value: unknown): boolean => isIanaTimeZone(value),
        defaultMessage: (): string => 'tz must be a valid IANA time zone',
      },
    },
    validationOptions,
  );
}

/** Parses only the literal query values `true` and `false`. */
function parseBooleanQueryValue(value: unknown): unknown {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return value;
}

export class ReportExportQueryDto {
  @ApiProperty({
    description: 'Report period type',
    enum: REPORT_TYPES,
    example: 'monthly',
  })
  @IsIn(REPORT_TYPES, { message: 'Type must be one of: monthly, yearly' })
  type: ReportType;

  @ApiProperty({
    description: 'Calendar year of the report (1970-2100)',
    type: Number,
    minimum: REPORT_MIN_YEAR,
    maximum: REPORT_MAX_YEAR,
    example: 2026,
  })
  @Type(() => Number)
  @IsInt({ message: 'Year must be an integer' })
  @Min(REPORT_MIN_YEAR, {
    message: `Year must be at least ${REPORT_MIN_YEAR}`,
  })
  @Max(REPORT_MAX_YEAR, {
    message: `Year must not exceed ${REPORT_MAX_YEAR}`,
  })
  year: number;

  @ApiPropertyOptional({
    description:
      'Calendar month (1-12). Required for monthly reports and rejected for yearly reports.',
    type: Number,
    minimum: REPORT_MIN_MONTH,
    maximum: REPORT_MAX_MONTH,
    example: 3,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Month must be an integer' })
  @Min(REPORT_MIN_MONTH, {
    message: `Month must be at least ${REPORT_MIN_MONTH}`,
  })
  @Max(REPORT_MAX_MONTH, {
    message: `Month must not exceed ${REPORT_MAX_MONTH}`,
  })
  month?: number;

  @ApiProperty({
    description: 'Output file format',
    enum: REPORT_FORMATS,
    example: 'pdf',
  })
  @IsIn(REPORT_FORMATS, { message: 'Format must be one of: pdf, csv' })
  format: ReportFormat;

  @ApiPropertyOptional({
    description:
      'CSV data set. Defaults to transactions. summary is valid only for yearly reports; rejected for PDF output.',
    enum: REPORT_CSV_KINDS,
    example: 'transactions',
  })
  @IsOptional()
  @IsIn(REPORT_CSV_KINDS, {
    message: 'Kind must be one of: transactions, summary, categories',
  })
  kind?: ReportCsvKind;

  @ApiPropertyOptional({
    description:
      'Whether to include the transaction table in a PDF. Defaults to true for monthly reports and false for yearly reports. Rejected for CSV output.',
    type: Boolean,
    example: true,
  })
  @IsOptional()
  @Transform(({ value }) => parseBooleanQueryValue(value))
  @IsBoolean({ message: 'includeTransactions must be true or false' })
  includeTransactions?: boolean;

  @ApiPropertyOptional({
    description:
      'ISO 4217 currency code used for display formatting and the CSV Currency column. Defaults to REPORT_DEFAULT_CURRENCY (USD).',
    example: 'USD',
  })
  @IsOptional()
  @IsString({ message: 'Currency must be a string' })
  @Matches(/^[A-Z]{3}$/, {
    message: 'Currency must be a 3-letter uppercase ISO 4217 code',
  })
  @IsSupportedCurrency({
    message: 'Currency must be a valid ISO 4217 currency code',
  })
  currency?: string;

  @ApiPropertyOptional({
    description:
      'IANA time zone used to determine today and format the generated-at timestamp. Defaults to UTC.',
    example: 'Africa/Kigali',
  })
  @IsOptional()
  @IsString({ message: 'tz must be a string' })
  @IsIanaTimeZone()
  tz?: string;
}
