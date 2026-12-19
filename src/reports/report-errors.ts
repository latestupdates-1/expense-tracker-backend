import {
  HttpException,
  HttpStatus,
  UnprocessableEntityException,
} from '@nestjs/common';

export const REPORT_NO_DATA_CODE = 'NO_DATA';
export const REPORT_TOO_MANY_TRANSACTIONS_CODE = 'TOO_MANY_TRANSACTIONS';
export const REPORT_TOO_MANY_CONCURRENT_EXPORTS_CODE =
  'TOO_MANY_CONCURRENT_EXPORTS';

export const REPORT_NO_DATA_MESSAGE = 'No transactions in this period.';

export function noDataException(): HttpException {
  return new UnprocessableEntityException({
    message: REPORT_NO_DATA_MESSAGE,
    code: REPORT_NO_DATA_CODE,
  });
}

export function tooManyTransactionsException(
  limit: number,
  format: 'pdf' | 'csv',
): HttpException {
  const suggestion =
    format === 'pdf'
      ? 'Narrow the period, disable includeTransactions, or export CSV instead.'
      : 'Narrow the period and try again.';

  return new UnprocessableEntityException({
    message: `Too many transactions for ${format.toUpperCase()} export (limit: ${limit}). ${suggestion}`,
    code: REPORT_TOO_MANY_TRANSACTIONS_CODE,
    errors: [
      {
        field: 'limit',
        message: `A ${format.toUpperCase()} export may contain at most ${limit} transactions.`,
      },
    ],
  });
}

export function tooManyConcurrentExportsException(): HttpException {
  return new HttpException(
    {
      message:
        'Too many concurrent exports. Wait for an existing export to finish and try again.',
      code: REPORT_TOO_MANY_CONCURRENT_EXPORTS_CODE,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
