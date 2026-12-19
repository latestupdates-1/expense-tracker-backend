import { Controller, Get, HttpStatus, Query, Res, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ApiStandardErrors } from '../common/swagger/api-responses.js';
import { SWAGGER_COOKIE_AUTH } from '../config/swagger.config.js';
import { ReportExportQueryDto } from './dto/report-export-query.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports')
@ApiCookieAuth(SWAGGER_COOKIE_AUTH)
@UseGuards(JwtAuthGuard)
@Controller('reports')
export class ReportsController {
  constructor(protected readonly reportsService: ReportsService) {}

  @Get('export')
  @ApiOperation({
    summary: 'Export a monthly or yearly report as PDF or CSV',
    description:
      'Streams a report for the authenticated user. Periods containing today in the requested time zone end at today and are marked partial. Amounts use exact decimal aggregation shared with the dashboard endpoints. PDF exports are A4 documents with summary, category and optional transaction sections; CSV exports are RFC 4180 UTF-8 files with a BOM and CRLF line endings. Transaction exports are validated and counted before the first byte is written. Row caps: PDF transactions default 5000 (REPORT_PDF_MAX_TRANSACTIONS), CSV transactions default 100000 (REPORT_CSV_MAX_TRANSACTIONS). At most 2 exports may run concurrently per user.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description:
      'Report file streamed as an attachment. The response is either application/pdf or text/csv; charset=utf-8.',
    headers: {
      'Content-Disposition': {
        description: 'Attachment filename for the generated report',
        schema: { type: 'string' },
      },
      'Cache-Control': {
        description: 'Always no-store',
        schema: { type: 'string', example: 'no-store' },
      },
      'X-Content-Type-Options': {
        description: 'Always nosniff',
        schema: { type: 'string', example: 'nosniff' },
      },
    },
    content: {
      'application/pdf': {
        schema: { type: 'string', format: 'binary' },
      },
      'text/csv': {
        schema: { type: 'string' },
        example:
          'Date,Description,Type,Category,Amount,Currency\r\n2026-01-05,Coffee,Expense,Food,-4.50,USD\r\n',
      },
    },
  })
  @ApiStandardErrors(400, 401, 422, 429, 500, {
    400: {
      description:
        'Invalid query combination, invalid parameter value, or period in the future',
      message: 'Validation failed',
      errors: [
        {
          field: 'month',
          message: 'Month is required when type is monthly',
        },
      ],
    },
    422: {
      description:
        'No transactions in the period, or the requested transaction row cap was exceeded',
      message: 'No transactions in this period.',
      code: 'NO_DATA',
    },
    429: {
      description: 'Too many concurrent exports for this user',
      message:
        'Too many concurrent exports. Wait for an existing export to finish and try again.',
      code: 'TOO_MANY_CONCURRENT_EXPORTS',
    },
  })
  async exportReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ReportExportQueryDto,
    @Res() response: Response,
  ): Promise<void> {
    await this.reportsService.exportReport(user, query, response);
  }
}
