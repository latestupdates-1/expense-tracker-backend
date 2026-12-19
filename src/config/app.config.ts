import { INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { setupSwagger } from './swagger.config.js';

/** Parses FRONTEND_URL into the list of origins allowed by CORS. */
export function getCorsOrigins(configService: ConfigService): string[] {
  return configService
    .getOrThrow<string>('FRONTEND_URL')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function configureApp(
  app: INestApplication,
  configService: ConfigService,
): void {
  app.use(helmet());
  app.enableCors({
    origin: getCorsOrigins(configService),
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  });
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');
  // Versioning must be enabled before Swagger generates the OpenAPI document
  // so documented paths include the prefix and version (e.g. /api/v1/auth/login).
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
    prefix: 'v',
  });
  setupSwagger(app, configService);
}
