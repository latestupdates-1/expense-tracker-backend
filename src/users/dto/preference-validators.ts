import {
  ValidateBy,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidationOptions,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { isSupportedCurrencyCode } from '../currencies.js';

/** Validates an uppercase ISO 4217 code against the supported currency list. */
export function IsSupportedCurrency(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isSupportedCurrency',
      validator: {
        validate: (value: unknown): boolean => isSupportedCurrencyCode(value),
        defaultMessage: (): string =>
          'Currency must be a valid ISO 4217 currency code',
      },
    },
    validationOptions,
  );
}

export interface PreferenceFieldCarrier {
  currency?: string;
  countryCode?: string | null;
  dateFormat?: unknown;
}

/** Requires at least one preference field so empty updates are rejected. */
@ValidatorConstraint({ name: 'atLeastOnePreferenceField', async: false })
export class AtLeastOnePreferenceFieldConstraint
  implements ValidatorConstraintInterface
{
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as PreferenceFieldCarrier;
    return (
      dto.currency !== undefined ||
      dto.countryCode !== undefined ||
      dto.dateFormat !== undefined
    );
  }

  defaultMessage(): string {
    return 'At least one preference field must be provided';
  }
}
