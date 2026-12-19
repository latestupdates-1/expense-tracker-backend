import { INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { getTrustProxyHops } from '../auth/auth.config.js';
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
  // Express derives req.ip (used for auth rate limits and security logs) from
  // the socket address plus this many trusted reverse-proxy hops. Never read
  // the raw X-Forwarded-For header from the client.
  const expressInstance = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, value: unknown) => void;
  };
  expressInstance.set?.('trust proxy', getTrustProxyHops(configService));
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
