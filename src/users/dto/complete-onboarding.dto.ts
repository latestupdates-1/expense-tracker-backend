import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsISO31661Alpha2,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { DateFormat } from '../../generated/prisma/client.js';
import { IsSupportedCurrency } from './preference-validators.js';

const normalizeCurrency = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const normalizeCountryCode = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim().toUpperCase();
  return trimmed === '' ? null : trimmed;
};

export const REMOVE_CATEGORY_IDS_MAX_LENGTH = 200;

/**
 * Saves the required onboarding preferences and marks onboarding complete in a
 * single transaction. `removeCategoryIds` are default or user categories the
 * user deselected in the Categories step; they are deleted only when they
 * belong to the authenticated user.
 */
export class CompleteOnboardingDto {
  @ApiProperty({
    description: 'Primary ISO 4217 currency code (for example USD, EUR or RWF)',
    example: 'RWF',
    minLength: 3,
    maxLength: 3,
  })
  @Transform(normalizeCurrency)
  @IsString({ message: 'Currency must be a string' })
  @IsSupportedCurrency()
  currency: string;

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
  @IsEnum(DateFormat, {
    message: 'Date format must be one of: DD_MM_YYYY, MM_DD_YYYY, YYYY_MM_DD',
    validateIf: (dto: CompleteOnboardingDto) => dto.dateFormat !== undefined,
  })
  dateFormat?: DateFormat;

  @ApiPropertyOptional({
    description:
      'IDs of the authenticated user categories to remove because they were deselected during onboarding.',
    type: [String],
    maxItems: REMOVE_CATEGORY_IDS_MAX_LENGTH,
    example: ['6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f'],
  })
  @IsOptional()
  @IsArray({ message: 'removeCategoryIds must be an array' })
  @ArrayMaxSize(REMOVE_CATEGORY_IDS_MAX_LENGTH, {
    message: `removeCategoryIds must not contain more than ${REMOVE_CATEGORY_IDS_MAX_LENGTH} items`,
  })
  @IsUUID('all', {
    each: true,
    message: 'Each removed category ID must be a valid UUID',
  })
  removeCategoryIds?: string[];
}
