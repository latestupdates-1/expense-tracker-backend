import { ConfigService } from '@nestjs/config';
import {
  EMAIL_DEFAULT_APP_NAME,
  EMAIL_DEFAULT_SEND_TIMEOUT_MS,
} from './email.constants.js';
import type {
  EmailConfig,
  EmailTransportKind,
  SmtpEmailConfig,
} from './email.types.js';

const EMAIL_TRANSPORT_VALUES: ReadonlyArray<EmailTransportKind> = [
  'smtp',
  'console',
];
const EMAIL_ADDRESS_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const APP_URL_PATTERN = /^https?:\/\/[^/\s]+$/;

function readString(
  source: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = source[key];
  return typeof value === 'string' ? value.trim() : undefined;
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Extracts the address from `Name <address>` or a bare address. */
export function extractEmailAddress(value: string): string {
  const match = /<([^>]+)>/.exec(value);
  return (match?.[1] ?? value).trim();
}

export function isEmailAddress(value: string): boolean {
  const address = extractEmailAddress(value);
  return address.length <= 254 && EMAIL_ADDRESS_PATTERN.test(address);
}

function invalidConfiguration(message: string): never {
  throw new Error(`Invalid environment configuration: ${message}`);
}

/** Frontend base URL used in email links, without a trailing slash. */
export function getAppUrl(configService: ConfigService): string {
  const configured = configService.get<string>('APP_URL')?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  const firstFrontendOrigin = configService
    .get<string>('FRONTEND_URL')
    ?.split(',')[0]
    ?.trim();
  return (firstFrontendOrigin || 'http://localhost:3001').replace(/\/+$/, '');
}

export function getAppName(configService: ConfigService): string {
  return (
    configService.get<string>('APP_NAME')?.trim() || EMAIL_DEFAULT_APP_NAME
  );
}

function getTransportKind(
  configService: ConfigService,
  nodeEnv: string,
): EmailTransportKind {
  const configured = configService
    .get<string>('EMAIL_TRANSPORT')
    ?.trim()
    .toLowerCase();

  if (!configured) {
    if (nodeEnv === 'production') {
      invalidConfiguration(
        'EMAIL_TRANSPORT is required in production (set EMAIL_TRANSPORT=smtp)',
      );
    }
    return 'console';
  }

  if (!EMAIL_TRANSPORT_VALUES.includes(configured as EmailTransportKind)) {
    invalidConfiguration('EMAIL_TRANSPORT must be one of: smtp, console');
  }

  return configured as EmailTransportKind;
}

function getRequiredString(configService: ConfigService, key: string): string {
  const value = configService.get<string>(key)?.trim();
  if (!value) {
    invalidConfiguration(`${key} is required when EMAIL_TRANSPORT=smtp`);
  }
  return value;
}

function resolveSmtpConfig(configService: ConfigService): SmtpEmailConfig {
  const password =
    configService.get<string>('SMTP_PASS')?.trim() ||
    configService.get<string>('SMTP_PASSWORD')?.trim();
  if (!password) {
    invalidConfiguration(
      'SMTP_PASS (or SMTP_PASSWORD) is required when EMAIL_TRANSPORT=smtp',
    );
  }

  const port = Number.parseInt(
    getRequiredString(configService, 'SMTP_PORT'),
    10,
  );
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    invalidConfiguration('SMTP_PORT must be a valid port number');
  }

  return {
    host: getRequiredString(configService, 'SMTP_HOST'),
    port,
    secure:
      configService.get<string>('SMTP_SECURE')?.trim().toLowerCase() === 'true',
    user: getRequiredString(configService, 'SMTP_USER'),
    pass: password,
  };
}

/** Reads validated email settings into the shape used by the service. */
export function resolveEmailConfig(configService: ConfigService): EmailConfig {
  const nodeEnv =
    configService.get<string>('NODE_ENV')?.trim() || 'development';
  const transport = getTransportKind(configService, nodeEnv);
  const appName = getAppName(configService);
  const configuredFrom = configService.get<string>('EMAIL_FROM')?.trim();
  if (transport === 'smtp' && !configuredFrom) {
    invalidConfiguration('EMAIL_FROM is required when EMAIL_TRANSPORT=smtp');
  }
  const from = configuredFrom || `${appName} <no-reply@myfinance.local>`;
  const replyTo = configService.get<string>('EMAIL_REPLY_TO')?.trim();

  return {
    nodeEnv,
    transport,
    from,
    ...(replyTo ? { replyTo } : {}),
    appUrl: getAppUrl(configService),
    appName,
    sendTimeoutMs: parsePositiveInteger(
      configService.get<string>('EMAIL_SEND_TIMEOUT_MS'),
      EMAIL_DEFAULT_SEND_TIMEOUT_MS,
    ),
    ...(transport === 'smtp'
      ? { smtp: resolveSmtpConfig(configService) }
      : {}),
  };
}

function requireSmtpSettings(config: Record<string, unknown>): void {
  const missing: string[] = [];
  if (!readString(config, 'SMTP_HOST')) missing.push('SMTP_HOST');
  if (!readString(config, 'SMTP_PORT')) missing.push('SMTP_PORT');
  if (!readString(config, 'SMTP_SECURE')) missing.push('SMTP_SECURE');
  if (!readString(config, 'SMTP_USER')) missing.push('SMTP_USER');
  if (
    !readString(config, 'SMTP_PASS') &&
    !readString(config, 'SMTP_PASSWORD')
  ) {
    missing.push('SMTP_PASS (or SMTP_PASSWORD)');
  }
  if (!readString(config, 'EMAIL_FROM')) missing.push('EMAIL_FROM');

  if (missing.length > 0) {
    invalidConfiguration(
      `${missing.join(', ')} required when EMAIL_TRANSPORT=smtp`,
    );
  }
}

function validateOptionalEmail(
  config: Record<string, unknown>,
  key: string,
): void {
  const value = readString(config, key);
  if (value && !isEmailAddress(value)) {
    invalidConfiguration(`${key} must contain a valid email address`);
  }
}

/**
 * Production-only and SMTP-specific rules that class-validator cannot express
 * cleanly. Messages name the variables but never echo their values.
 */
export function validateEmailEnvironment(
  config: Record<string, unknown>,
): void {
  const nodeEnv = readString(config, 'NODE_ENV') ?? 'development';
  const transport = readString(config, 'EMAIL_TRANSPORT')?.toLowerCase();

  if (
    transport &&
    !EMAIL_TRANSPORT_VALUES.includes(transport as EmailTransportKind)
  ) {
    // The class-validator decorator reports this with the standard shape.
    return;
  }

  if (nodeEnv === 'production') {
    if (!transport) {
      invalidConfiguration(
        'EMAIL_TRANSPORT is required in production (set EMAIL_TRANSPORT=smtp)',
      );
    }
    if (transport === 'console') {
      invalidConfiguration(
        'EMAIL_TRANSPORT=console is not allowed in production; use EMAIL_TRANSPORT=smtp',
      );
    }
    if (!readString(config, 'APP_URL')) {
      invalidConfiguration('APP_URL is required in production');
    }
  }

  if (transport === 'smtp') {
    requireSmtpSettings(config);
  }

  const appUrl = readString(config, 'APP_URL');
  if (appUrl) {
    if (!APP_URL_PATTERN.test(appUrl) || appUrl.endsWith('/')) {
      invalidConfiguration(
        'APP_URL must be an http(s) URL without a trailing slash or path',
      );
    }
  }

  validateOptionalEmail(config, 'EMAIL_FROM');
  validateOptionalEmail(config, 'EMAIL_REPLY_TO');
}
