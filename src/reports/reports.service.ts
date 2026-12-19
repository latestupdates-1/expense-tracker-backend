import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  ReportClientDisconnectedError,
  ReportTimeoutError,
  raceWithAbort,
  throwIfAborted,
} from './report-abort.js';
import { ReportBuilderService } from './report-builder.service.js';
import {
  getReportLimits,
  REPORT_EXPORT_TIMEOUT_MS,
  type ReportLimits,
} from './report-config.js';
import {
  renderCategoriesCsv,
  renderCsvTransactionHeader,
  renderCsvTransactionRow,
  renderSummaryCsv,
} from './report-csv.renderer.js';
import {
  noDataException,
  tooManyConcurrentExportsException,
  tooManyTransactionsException,
} from './report-errors.js';
import { ReportExportLimiter } from './report-export-limiter.js';
import {
  normalizeReportQuery,
  resolveReportPeriod,
  type NormalizedReportQuery,
  type ReportPeriod,
} from './report-period.js';
import { streamReportPdf } from './report-pdf.renderer.js';
import type { ReportExportQueryDto } from './dto/report-export-query.dto.js';

function two(value: number): string {
  return String(value).padStart(2, '0');
}

export function getReportFilename(
  query: NormalizedReportQuery,
  period: ReportPeriod,
): string {
  if (query.format === 'pdf') {
    return query.type === 'monthly'
      ? `my-finance-report-${query.year}-${two(period.month as number)}.pdf`
      : `my-finance-report-${query.year}.pdf`;
  }

  if (query.kind === 'summary') {
    return `my-finance-summary-${query.year}.csv`;
  }

  const stem = query.kind === 'transactions' ? 'transactions' : 'categories';
  return query.type === 'monthly'
    ? `my-finance-${stem}-${query.year}-${two(period.month as number)}.csv`
    : `my-finance-${stem}-${query.year}.csv`;
}

function setDownloadHeaders(
  response: Response,
  contentType: string,
  filename: string,
): void {
  response.setHeader('Content-Type', contentType);
  response.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"`,
  );
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
}

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);
  private readonly limits: ReportLimits;

  constructor(
    configService: ConfigService,
    private readonly builder: ReportBuilderService,
    private readonly limiter: ReportExportLimiter,
  ) {
    this.limits = getReportLimits(configService);
  }

  async exportReport(
    user: AuthenticatedUser,
    queryDto: ReportExportQueryDto,
    response: Response,
  ): Promise<void> {
    const now = new Date();
    const query = normalizeReportQuery(
      queryDto,
      now,
      this.limits.defaultCurrency,
    );
    const period = resolveReportPeriod(query, now);

    const transactionCount = await this.builder.countTransactions(
      user.id,
      period,
    );
    if (transactionCount === 0) {
      throw noDataException();
    }

    const streamsTransactions =
      query.format === 'csv' && query.kind === 'transactions';
    const pdfIncludesTransactions =
      query.format === 'pdf' && query.includeTransactions;

    if (streamsTransactions || pdfIncludesTransactions) {
      const limit = streamsTransactions
        ? this.limits.csvMaxTransactions
        : this.limits.pdfMaxTransactions;
      if (transactionCount > limit) {
        throw tooManyTransactionsException(limit, query.format);
      }
    }

    const release = this.limiter.acquire(user.id);
    if (!release) {
      throw tooManyConcurrentExportsException();
    }

    const startedAt = Date.now();
    let outcome = 'success';
    let rowCount =
      query.format === 'csv' && query.kind === 'summary'
        ? 0
        : transactionCount;

    const abortController = new AbortController();
    const onClose = (): void => {
      if (!response.writableEnded) {
        abortController.abort(new ReportClientDisconnectedError());
      }
    };
    response.on('close', onClose);

    const timeout = setTimeout(() => {
      abortController.abort(new ReportTimeoutError());
    }, REPORT_EXPORT_TIMEOUT_MS);
    timeout.unref();

    const signal = abortController.signal;

    try {
      if (streamsTransactions) {
        rowCount = 0;
        setDownloadHeaders(
          response,
          'text/csv; charset=utf-8',
          getReportFilename(query, period),
        );
        await pipeline(
          Readable.from(
            this.csvTransactionChunks(
              user.id,
              period,
              query.currency,
              signal,
              (count) => {
                rowCount = count;
              },
            ),
          ),
          response,
        );
      } else {
        const data = await raceWithAbort(
          this.builder.buildReport(
            user,
            query,
            period,
            transactionCount,
            pdfIncludesTransactions,
            pdfIncludesTransactions ? this.limits.pdfMaxTransactions : 0,
            signal,
          ),
          signal,
        );

        throwIfAborted(signal);

        if (query.format === 'csv') {
          const csv =
            query.kind === 'summary'
              ? renderSummaryCsv(data)
              : renderCategoriesCsv(data);
          rowCount =
            query.kind === 'summary'
              ? data.months.length
              : data.categories.length;
          setDownloadHeaders(
            response,
            'text/csv; charset=utf-8',
            getReportFilename(query, period),
          );
          await pipeline(Readable.from([csv]), response);
        } else {
          rowCount = pdfIncludesTransactions
            ? data.transactions.length
            : 0;
          setDownloadHeaders(
            response,
            'application/pdf',
            getReportFilename(query, period),
          );
          await streamReportPdf(
            data,
            { includeTransactions: pdfIncludesTransactions },
            response,
          );
        }
      }
    } catch (error) {
      if (error instanceof ReportTimeoutError) {
        outcome = 'timeout';
      } else if (error instanceof ReportClientDisconnectedError) {
        outcome = 'client_disconnect';
      } else {
        outcome = 'error';
      }

      if (response.headersSent || response.destroyed) {
        if (!response.destroyed) {
          response.destroy(error instanceof Error ? error : undefined);
        }
        return;
      }

      throw error;
    } finally {
      clearTimeout(timeout);
      response.off('close', onClose);
      release();
      this.logExport(user.id, query, period, transactionCount, rowCount, {
        startedAt,
        outcome,
      });
    }
  }

  private async *csvTransactionChunks(
    userId: string,
    period: ReportPeriod,
    currency: string,
    signal: AbortSignal,
    onCount: (count: number) => void,
  ): AsyncGenerator<string> {
    yield renderCsvTransactionHeader();
    let buffer = '';
    let count = 0;

    for await (const transaction of this.builder.iterateTransactions(
      userId,
      period,
      signal,
    )) {
      throwIfAborted(signal);
      buffer += renderCsvTransactionRow(transaction, currency);
      count += 1;
      onCount(count);

      if (buffer.length >= 64 * 1024) {
        yield buffer;
        buffer = '';
      }
    }

    if (buffer.length > 0) {
      yield buffer;
    }
  }

  private logExport(
    userId: string,
    query: NormalizedReportQuery,
    period: ReportPeriod,
    transactionCount: number,
    rowCount: number,
    extra: { startedAt: number; outcome: string },
  ): void {
    this.logger.log(
      JSON.stringify({
        event: 'report_export',
        userId,
        type: query.type,
        year: query.year,
        month: period.month ?? null,
        format: query.format,
        kind: query.format === 'csv' ? query.kind : null,
        includeTransactions:
          query.format === 'pdf' ? query.includeTransactions : null,
        currency: query.currency,
        tz: query.tz,
        transactionCount,
        rowCount,
        durationMs: Date.now() - extra.startedAt,
        outcome: extra.outcome,
      }),
    );
  }
}
