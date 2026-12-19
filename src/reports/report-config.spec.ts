import { ConfigService } from '@nestjs/config';
import { getReportLimits } from './report-config.js';

function configWith(values: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('getReportLimits', () => {
  it('uses documented defaults', () => {
    expect(getReportLimits(configWith({}))).toEqual({
      defaultCurrency: 'USD',
      pdfMaxTransactions: 5000,
      csvMaxTransactions: 100000,
    });
  });

  it('reads overrides from configuration', () => {
    expect(
      getReportLimits(
        configWith({
          REPORT_DEFAULT_CURRENCY: 'EUR',
          REPORT_PDF_MAX_TRANSACTIONS: '12',
          REPORT_CSV_MAX_TRANSACTIONS: '34',
        }),
      ),
    ).toEqual({
      defaultCurrency: 'EUR',
      pdfMaxTransactions: 12,
      csvMaxTransactions: 34,
    });
  });
});
