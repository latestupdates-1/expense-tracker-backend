import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AUTH_COOKIE_NAME } from '../auth/auth.constants.js';
import { CreateCategoryDto } from '../categories/dto/create-category.dto.js';
import { UpdateCategoryDto } from '../categories/dto/update-category.dto.js';
import {
  ApiErrorItemDto,
  ApiErrorResponseDto,
  ApiSuccessResponseDto,
} from '../common/dto/api-response.dto.js';
import {
  CategoryExpenseDto,
  CategorySpendingReportDto,
} from '../dashboard/dto/category-spending.dto.js';
import { DashboardSummaryDto } from '../dashboard/dto/dashboard-summary.dto.js';
import { MonthlyReportDto } from '../dashboard/dto/monthly-report.dto.js';
import { RecentTransactionsDto } from '../dashboard/dto/recent-transactions.dto.js';
import { CreateTransactionDto } from '../transactions/dto/create-transaction.dto.js';
import { BulkCreateTransactionsDto } from '../transactions/dto/bulk-create-transactions.dto.js';
import { UpdateTransactionDto } from '../transactions/dto/update-transaction.dto.js';
import { CompleteOnboardingDto } from '../users/dto/complete-onboarding.dto.js';
import { UpdatePreferencesDto } from '../users/dto/update-preferences.dto.js';

export const SWAGGER_PATH = 'api/docs';
export const SWAGGER_JSON_PATH = 'api/docs-json';
export const SWAGGER_COOKIE_AUTH = 'cookieAuth';
export { AUTH_COOKIE_NAME };

export const API_TAGS = [
  {
    name: 'Auth',
    description: 'Registration, login, logout and authentication',
  },
  { name: 'Users', description: 'User account and profile management' },
  {
    name: 'Onboarding',
    description: 'First-time financial preferences onboarding',
  },
  {
    name: 'Categories',
    description: 'User-owned income and expense categories',
  },
  { name: 'Transactions', description: 'Income and expense records' },
  {
    name: 'Dashboard',
    description: 'Financial summaries and aggregations',
  },
  {
    name: 'Reports',
    description: 'Streamed PDF and CSV report exports',
  },
] as const;

/**
 * Swagger is enabled outside production by default. It can be forced on or
 * off with SWAGGER_ENABLED=true|false (for example, to protect it in production).
 */
export function isSwaggerEnabled(configService: ConfigService): boolean {
  const override = configService.get<string>('SWAGGER_ENABLED');
  if (override !== undefined) {
    return override.toLowerCase() === 'true';
  }

  return configService.get<string>('NODE_ENV') !== 'production';
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('Personal Expense Management API')
    .setDescription(
      'REST API for a multi-user Personal Expense Management System.',
    )
    .setVersion('1.0');

  for (const tag of API_TAGS) {
    builder.addTag(tag.name, tag.description);
  }

  // Cookie-based JWT scheme only. Protected routes opt in with
  // @ApiCookieAuth(SWAGGER_COOKIE_AUTH), keeping public routes unmarked.
  builder.addCookieAuth(
    AUTH_COOKIE_NAME,
    {
      type: 'apiKey',
      description:
        'JWT access token stored in an HttpOnly cookie. Browsers send it automatically on credentialed requests.',
    },
    SWAGGER_COOKIE_AUTH,
  );

  return SwaggerModule.createDocument(app, builder.build(), {
    extraModels: [
      ApiSuccessResponseDto,
      ApiErrorResponseDto,
      ApiErrorItemDto,
      CreateCategoryDto,
      UpdateCategoryDto,
      CreateTransactionDto,
      BulkCreateTransactionsDto,
      UpdateTransactionDto,
      DashboardSummaryDto,
      MonthlyReportDto,
      CategoryExpenseDto,
      CategorySpendingReportDto,
      RecentTransactionsDto,
      UpdatePreferencesDto,
      CompleteOnboardingDto,
    ],
  });
}

export function setupSwagger(
  app: INestApplication,
  configService: ConfigService,
): void {
  if (!isSwaggerEnabled(configService)) {
    return;
  }

  const document = createOpenApiDocument(app);
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: SWAGGER_JSON_PATH,
    customSiteTitle: 'Personal Expense Management API Docs',
  });
}
