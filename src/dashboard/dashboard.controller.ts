import { Controller, Get, HttpStatus, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ResponseMessage } from '../common/decorators/response-message.decorator.js';
import {
  ApiStandardErrors,
  ApiSuccessResponse,
} from '../common/swagger/api-responses.js';
import { SWAGGER_COOKIE_AUTH } from '../config/swagger.config.js';
import { DashboardService } from './dashboard.service.js';
import { CategorySpendingQueryDto } from './dto/category-spending-query.dto.js';
import { CategorySpendingReportDto } from './dto/category-spending.dto.js';
import { DashboardSummaryDto } from './dto/dashboard-summary.dto.js';
import { MonthlyReportQueryDto } from './dto/monthly-report-query.dto.js';
import { MonthlyReportDto } from './dto/monthly-report.dto.js';
import { RecentTransactionsQueryDto } from './dto/recent-transactions-query.dto.js';
import { RecentTransactionsDto } from './dto/recent-transactions.dto.js';

/**
 * Dashboard routes. The owner always comes from `@CurrentUser('id')`; no
 * userId is read from query parameters or the request body.
 */
@ApiTags('Dashboard')
@ApiCookieAuth(SWAGGER_COOKIE_AUTH)
@UseGuards(JwtAuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(protected readonly dashboardService: DashboardService) {}

  @Get('summary')
  @ResponseMessage('Dashboard summary retrieved successfully')
  @ApiOperation({
    summary: 'Get the financial summary for the authenticated user',
    description:
      'Returns income, expense and balance totals from all transactions owned by the authenticated user, plus the same totals for the current calendar month in UTC (from the first day of the month at 00:00 UTC up to, but not including, the first day of the next month). Calculations use database-level decimal aggregation and Prisma Decimal arithmetic; amounts are returned as two-decimal strings, and empty totals are returned as "0.00".',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: DashboardSummaryDto,
    message: 'Dashboard summary retrieved successfully',
    example: {
      totalIncome: '3000.00',
      totalExpenses: '125.50',
      balance: '2874.50',
      monthlyIncome: '2500.00',
      monthlyExpenses: '25.50',
      monthlyBalance: '2474.50',
    },
  })
  @ApiStandardErrors(401, 500)
  getSummary(@CurrentUser('id') userId: string) {
    return this.dashboardService.getSummary(userId);
  }

  @Get('monthly')
  @ResponseMessage('Monthly report retrieved successfully')
  @ApiOperation({
    summary: 'Get monthly financial summaries for the authenticated user',
    description:
      'Returns income, expense and balance totals for consecutive calendar months of a selected year, in chronological order starting with January. year defaults to the current UTC year; months defaults to 12 and must be between 1 and 12, so year=2026&months=3 returns January through March 2026. All transactions are scoped to the authenticated user. Months without transactions are included with "0.00" totals. Dates use UTC calendar-month boundaries and calculations use database-level decimal aggregation with Prisma Decimal arithmetic; monetary values are returned as two-decimal strings.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: MonthlyReportDto,
    message: 'Monthly report retrieved successfully',
    example: {
      months: [
        {
          month: 1,
          year: 2026,
          totalIncome: '150000.00',
          totalExpenses: '90000.00',
          balance: '60000.00',
        },
        {
          month: 2,
          year: 2026,
          totalIncome: '0.00',
          totalExpenses: '0.00',
          balance: '0.00',
        },
      ],
    },
  })
  @ApiStandardErrors(400, 401, 500, {
    400: {
      errors: [{ field: 'months', message: 'Months must not exceed 12' }],
    },
  })
  getMonthlyReport(
    @CurrentUser('id') userId: string,
    @Query() query: MonthlyReportQueryDto,
  ) {
    return this.dashboardService.getMonthlyReport(userId, query);
  }

  @Get('categories')
  @ResponseMessage('Category spending retrieved successfully')
  @ApiOperation({
    summary: 'Get expense spending by category for the authenticated user',
    description:
      'Aggregates EXPENSE transactions owned by the authenticated user by category, optionally limited to an inclusive UTC date range. startDate and endDate are optional YYYY-MM-DD dates and startDate later than endDate returns 400. Only EXPENSE transactions are included. Uncategorized expenses, including transactions whose category was deleted, appear as a separate entry with categoryId null and categoryName "Uncategorized" when applicable. Each category percentage is its share of totalExpenses rounded to two decimal places; when there are no expenses, totalExpenses is "0.00" and categories is empty. Amounts use database-level decimal aggregation and Prisma Decimal arithmetic and are returned as two-decimal strings. Categories are ordered by totalAmount descending, then category name ascending.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CategorySpendingReportDto,
    message: 'Category spending retrieved successfully',
    example: {
      totalExpenses: '400.00',
      categories: [
        {
          categoryId: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
          categoryName: 'Rent',
          totalAmount: '200.00',
          percentage: '50.00',
        },
        {
          categoryId: '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
          categoryName: 'Food',
          totalAmount: '120.00',
          percentage: '30.00',
        },
        {
          categoryId: null,
          categoryName: 'Uncategorized',
          totalAmount: '80.00',
          percentage: '20.00',
        },
      ],
    },
  })
  @ApiStandardErrors(400, 401, 500, {
    400: {
      errors: [
        {
          field: 'endDate',
          message: 'Start date must not be after end date',
        },
      ],
    },
  })
  getCategorySpending(
    @CurrentUser('id') userId: string,
    @Query() query: CategorySpendingQueryDto,
  ) {
    return this.dashboardService.getCategorySpending(userId, query);
  }

  @Get('recent')
  @ResponseMessage('Recent transactions retrieved successfully')
  @ApiOperation({
    summary: 'Get recent transactions for the authenticated user',
    description:
      "Returns the authenticated user's latest transactions ordered by transactionDate descending, then createdAt descending (with id descending as a deterministic final tie-breaker). The optional limit parameter controls how many records are returned: it defaults to 5 and must be an integer from 1 to 20. The optional type filter accepts INCOME or EXPENSE; omit it to include both. Each record uses the same shape as the Transactions endpoints, including categoryId and an embedded category summary when categorized, or null values when uncategorized. Amounts are serialized as two-decimal strings.",
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: RecentTransactionsDto,
    message: 'Recent transactions retrieved successfully',
    example: {
      transactions: [
        {
          id: '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
          description: 'Lunch with the team',
          amount: '25.50',
          type: 'EXPENSE',
          transactionDate: '2026-12-17',
          categoryId: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
          category: {
            id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
            name: 'Food',
            type: 'EXPENSE',
          },
          createdAt: '2026-12-17T12:00:00.000Z',
          updatedAt: '2026-12-17T12:00:00.000Z',
        },
        {
          id: '9c3e5d7f-2a4b-4c6d-8e9f-3b5d7f9a1c2e',
          description: 'Freelance payment',
          amount: '500.00',
          type: 'INCOME',
          transactionDate: '2026-12-16',
          categoryId: null,
          category: null,
          createdAt: '2026-12-16T09:00:00.000Z',
          updatedAt: '2026-12-16T09:00:00.000Z',
        },
      ],
    },
  })
  @ApiStandardErrors(400, 401, 500, {
    400: {
      errors: [{ field: 'limit', message: 'Limit must not exceed 20' }],
    },
  })
  getRecentTransactions(
    @CurrentUser('id') userId: string,
    @Query() query: RecentTransactionsQueryDto,
  ) {
    return this.dashboardService.getRecentTransactions(userId, query);
  }
}
