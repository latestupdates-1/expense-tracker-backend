import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsISO31661Alpha2,
  IsOptional,
  IsString,
  Validate,
} from 'class-validator';
import { DateFormat } from '../../generated/prisma/client.js';
import {
  AtLeastOnePreferenceFieldConstraint,
  IsSupportedCurrency,
} from './preference-validators.js';

const normalizeCurrency = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const normalizeCountryCode = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim().toUpperCase();
  return trimmed === '' ? null : trimmed;
};

/**
 * Partial update of the authenticated user's financial preferences. Used when
 * onboarding preferences are saved between steps and later from Settings.
 */
export class UpdatePreferencesDto {
  @ApiPropertyOptional({
    description: 'Primary ISO 4217 currency code (for example USD, EUR or RWF)',
    example: 'RWF',
    minLength: 3,
    maxLength: 3,
  })
  @Validate(AtLeastOnePreferenceFieldConstraint)
  @Transform(normalizeCurrency)
  @IsString({
    message: 'Currency must be a string',
    validateIf: (dto: UpdatePreferencesDto) => dto.currency !== undefined,
  })
  @IsSupportedCurrency({
    validateIf: (dto: UpdatePreferencesDto) => dto.currency !== undefined,
  })
  currency?: string;

  @ApiPropertyOptional({
    description:
      'Optional ISO 3166-1 alpha-2 country or region code. Send null or an empty string to clear it.',
    example: 'RW',
    nullable: true,
    minLength: 2,
    maxLength: 2,
  })
  @IsOptional()
  @Transform(normalizeCountryCode)
  @IsString({ message: 'Country or region must be a string' })
  @IsISO31661Alpha2({
    message: 'Country or region must be a valid ISO 3166-1 alpha-2 code',
  })
  countryCode?: string | null;

  @ApiPropertyOptional({
    description: 'Preferred date format',
    enum: DateFormat,
    enumName: 'DateFormat',
    example: DateFormat.DD_MM_YYYY,
  })
  // Not `@IsOptional()`: null is not a valid date format.
  @IsEnum(DateFormat, {
    message: 'Date format must be one of: DD_MM_YYYY, MM_DD_YYYY, YYYY_MM_DD',
    validateIf: (dto: UpdatePreferencesDto) => dto.dateFormat !== undefined,
  })
  dateFormat?: DateFormat;
}
