/**
 * ISO 4217 currency codes supported by the API. Sourced from the runtime's
 * ICU data so the backend and the frontend selector stay in sync.
 */
export const SUPPORTED_CURRENCY_CODES: ReadonlySet<string> = new Set(
  Intl.supportedValuesOf('currency'),
);

export function isSupportedCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && SUPPORTED_CURRENCY_CODES.has(value);
}
