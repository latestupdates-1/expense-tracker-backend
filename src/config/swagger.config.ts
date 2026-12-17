import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import {
  ApiErrorItemDto,
  ApiErrorResponseDto,
  ApiSuccessResponseDto,
} from '../common/dto/api-response.dto.js';

export const SWAGGER_PATH = 'api/docs';
export const SWAGGER_JSON_PATH = 'api/docs-json';
export const SWAGGER_COOKIE_AUTH = 'cookieAuth';
export const AUTH_COOKIE_NAME = 'access_token';

export const API_TAGS = [
  {
    name: 'Auth',
    description: 'Registration, login, logout and authentication',
  },
  { name: 'Users', description: 'User account and profile management' },
  {
    name: 'Categories',
    description: 'User-owned income and expense categories',
  },
  { name: 'Transactions', description: 'Income and expense records' },
  {
    name: 'Dashboard',
    description: 'Financial summaries and aggregations',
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
    extraModels: [ApiSuccessResponseDto, ApiErrorResponseDto, ApiErrorItemDto],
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
