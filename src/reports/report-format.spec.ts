import { Prisma } from '../generated/prisma/client.js';
import {
  formatCurrency,
  formatSavingsRate,
  formatShare,
  formatSignedCurrency,
} from './report-format.js';

const decimal = (value: string) => new Prisma.Decimal(value);

describe('report formatting', () => {
  it('formats currency with Intl grouping and currency fraction digits', () => {
    expect(formatCurrency(decimal('1234567.5'), 'USD')).toBe(
      '$1,234,567.50',
    );
    // JPY has zero fraction digits in Intl.
    expect(formatCurrency(decimal('1234.5'), 'JPY')).toBe('¥1,235');
  });

  it('uses the real Unicode minus and a plus sign for signed values', () => {
    expect(formatSignedCurrency(decimal('25.5'), 'USD')).toBe('+$25.50');
    expect(formatSignedCurrency(decimal('-25.5'), 'USD')).toBe(
      '\u2212$25.50',
    );
    expect(formatSignedCurrency(decimal('0'), 'USD')).toBe('$0.00');
  });

  it('formats shares to one decimal and handles tiny positive shares', () => {
    expect(formatShare(decimal('50'))).toBe('50.0%');
    expect(formatShare(decimal('33.3333'))).toBe('33.3%');
    expect(formatShare(decimal('0.04'))).toBe('<0.1%');
    expect(formatShare(decimal('0'))).toBe('0.0%');
  });

  it('formats savings rate as one decimal, with a real minus, or an em dash when null', () => {
    expect(formatSavingsRate(decimal('42.345'))).toBe('42.3%');
    expect(formatSavingsRate(decimal('-12.34'))).toBe('\u221212.3%');
    expect(formatSavingsRate(null)).toBe('\u2014');
  });
});
