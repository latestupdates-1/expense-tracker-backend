import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DateFormat } from '../../generated/prisma/client.js';
import { CompleteOnboardingDto } from './complete-onboarding.dto.js';
import { UpdatePreferencesDto } from './update-preferences.dto.js';

async function validateDto<T extends object>(
  cls: new () => T,
  input: Record<string, unknown>,
) {
  const dto = plainToInstance(cls, input);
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
}

describe('UpdatePreferencesDto', () => {
  it('accepts and normalizes valid preference updates', async () => {
    const { dto, errors } = await validateDto(UpdatePreferencesDto, {
      currency: ' rwf ',
      countryCode: ' rw ',
      dateFormat: DateFormat.DD_MM_YYYY,
    });

    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject({
      currency: 'RWF',
      countryCode: 'RW',
      dateFormat: DateFormat.DD_MM_YYYY,
    });
  });

  it('allows clearing the optional country code', async () => {
    const withNull = await validateDto(UpdatePreferencesDto, {
      countryCode: null,
    });
    expect(withNull.errors).toHaveLength(0);
    expect(withNull.dto.countryCode).toBeNull();

    const withBlank = await validateDto(UpdatePreferencesDto, {
      countryCode: '   ',
    });
    expect(withBlank.errors).toHaveLength(0);
    expect(withBlank.dto.countryCode).toBeNull();
  });

  it('rejects an empty update', async () => {
    const { fields } = await validateDto(UpdatePreferencesDto, {});

    expect(fields).toContainEqual({
      field: 'currency',
      message: 'At least one preference field must be provided',
    });
  });

  it('rejects unsupported currency codes, invalid regions and invalid date formats', async () => {
    const invalidCurrency = await validateDto(UpdatePreferencesDto, {
      currency: 'ZZZ',
    });
    expect(invalidCurrency.fields).toContainEqual({
      field: 'currency',
      message: 'Currency must be a valid ISO 4217 currency code',
    });

    const nullCurrency = await validateDto(UpdatePreferencesDto, {
      currency: null,
    });
    expect(nullCurrency.fields).toContainEqual({
      field: 'currency',
      message: 'Currency must be a string',
    });

    const invalidRegion = await validateDto(UpdatePreferencesDto, {
      countryCode: 'ZZ',
    });
    expect(invalidRegion.fields).toContainEqual({
      field: 'countryCode',
      message:
        'Country or region must be a valid ISO 3166-1 alpha-2 code',
    });

    const invalidDateFormat = await validateDto(UpdatePreferencesDto, {
      dateFormat: 'YYYY/MM/DD',
    });
    expect(invalidDateFormat.fields).toContainEqual({
      field: 'dateFormat',
      message:
        'Date format must be one of: DD_MM_YYYY, MM_DD_YYYY, YYYY_MM_DD',
    });
  });
});

describe('CompleteOnboardingDto', () => {
  it('accepts a complete payload and normalizes codes', async () => {
    const { dto, errors } = await validateDto(CompleteOnboardingDto, {
      currency: ' rwf ',
      countryCode: ' rw ',
      dateFormat: DateFormat.DD_MM_YYYY,
      removeCategoryIds: ['11111111-2222-4333-8444-555555555555'],
    });

    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject({
      currency: 'RWF',
      countryCode: 'RW',
      dateFormat: DateFormat.DD_MM_YYYY,
    });
  });

  it('requires a supported currency', async () => {
    const missing = await validateDto(CompleteOnboardingDto, {});
    expect(missing.fields).toContainEqual({
      field: 'currency',
      message: 'Currency must be a string',
    });

    const unsupported = await validateDto(CompleteOnboardingDto, {
      currency: 'ABC',
    });
    expect(unsupported.fields).toContainEqual({
      field: 'currency',
      message: 'Currency must be a valid ISO 4217 currency code',
    });
  });

  it('rejects non-UUID removed category IDs', async () => {
    const { fields } = await validateDto(CompleteOnboardingDto, {
      currency: 'USD',
      removeCategoryIds: ['not-a-uuid'],
    });
    expect(fields).toContainEqual({
      field: 'removeCategoryIds',
      message: 'Each removed category ID must be a valid UUID',
    });
  });
});
