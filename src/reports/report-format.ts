import { Prisma } from '../generated/prisma/client.js';

export const REPORT_LOCALE = 'en-US';
export const REPORT_MINUS_SIGN = '\u2212';
export const REPORT_EMPTY_VALUE = '\u2014';

/** Currency fraction digits come from Intl, not from a hard-coded 2. */
export function getCurrencyFractionDigits(currency: string): number {
  return (
    new Intl.NumberFormat(REPORT_LOCALE, {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

/**
 * Formats a decimal for display. Decimal arithmetic stays exact until this
 * point; Number is only used for the final Intl grouping/formatting pass.
 */
export function formatCurrency(
  amount: Prisma.Decimal,
  currency: string,
): string {
  const fractionDigits = getCurrencyFractionDigits(currency);
  const value = Number(amount.toFixed(fractionDigits));

  return new Intl.NumberFormat(REPORT_LOCALE, {
    style: 'currency',
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * Signed display value for PDF output. Uses the real Unicode minus (U+2212)
 * and a plus sign so gains and losses remain distinguishable in black/white.
 */
export function formatSignedCurrency(
  amount: Prisma.Decimal,
  currency: string,
): string {
  if (amount.isZero()) {
    return formatCurrency(amount, currency);
  }

  const formatted = formatCurrency(amount.abs(), currency);
  return amount.isNegative()
    ? `${REPORT_MINUS_SIGN}${formatted}`
    : `+${formatted}`;
}

/** Plain two-decimal decimal string for machine-readable CSV fields. */
export function formatCsvAmount(amount: Prisma.Decimal): string {
  return amount.toFixed(2);
}

export function formatPercentage1(value: Prisma.Decimal): string {
  const rounded = value.toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP);
  const magnitude = rounded.abs().toFixed(1);
  return rounded.isNegative() && !rounded.isZero()
    ? `${REPORT_MINUS_SIGN}${magnitude}%`
    : `${magnitude}%`;
}

/**
 * Category share. Positive shares that round to zero display `<0.1%` rather
 * than a misleading `0.0%`.
 */
export function formatShare(share: Prisma.Decimal): string {
  const rounded = share.toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP);
  if (share.isPositive() && !share.isZero() && rounded.isZero()) {
    return '<0.1%';
  }

  return `${rounded.toFixed(1)}%`;
}

export function formatSavingsRate(rate: Prisma.Decimal | null): string {
  return rate === null ? REPORT_EMPTY_VALUE : formatPercentage1(rate);
}
