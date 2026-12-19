import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsPort,
  IsString,
  Matches,
  MinLength,
  validateSync,
} from 'class-validator';
import { validateAuthEnvironment } from '../auth/auth.config.js';
import { validateEmailEnvironment } from '../email/email.config.js';
import { IsSupportedCurrency } from '../users/dto/preference-validators.js';
import { DURATION_PATTERN } from './duration.js';

export class EnvironmentVariables {
  @IsString({ message: 'DATABASE_URL must be a string' })
  @Matches(/^postgres(ql)?:\/\//, {
    message: 'DATABASE_URL must be a PostgreSQL connection URL',
  })
  DATABASE_URL: string;

  @IsOptional()
  @IsPort({ message: 'PORT must be a valid port number' })
  PORT?: string;

  @IsOptional()
  @IsIn(['development', 'test', 'production'], {
    message: 'NODE_ENV must be one of: development, test, production',
  })
  NODE_ENV?: string;

  @IsString({ message: 'FRONTEND_URL must be a string' })
  @Matches(/^https?:\/\/[^,\s/]+(,\s*https?:\/\/[^,\s/]+)*$/, {
    message:
      'FRONTEND_URL must be one or more comma-separated http(s) origins (e.g. http://localhost:5173)',
  })
  FRONTEND_URL: string;

  @IsString({ message: 'JWT_SECRET must be a string' })
  @MinLength(32, { message: 'JWT_SECRET must be at least 32 characters long' })
  @Matches(/^\S+$/, { message: 'JWT_SECRET must not contain whitespace' })
  JWT_SECRET: string;

  @IsString({ message: 'JWT_EXPIRES_IN must be a string' })
  @Matches(DURATION_PATTERN, {
    message:
      'JWT_EXPIRES_IN must be a positive duration such as 900s, 15m, 1h or 7d',
  })
  JWT_EXPIRES_IN: string;

  @IsOptional()
  @IsString({ message: 'JWT_REFRESH_EXPIRES_IN must be a string' })
  @Matches(DURATION_PATTERN, {
    message:
      'JWT_REFRESH_EXPIRES_IN must be a positive duration such as 1d, 7d or 30d',
  })
  JWT_REFRESH_EXPIRES_IN?: string;

  @IsOptional()
  @Matches(/^(true|false)$/i, {
    message: 'SWAGGER_ENABLED must be true or false',
  })
  SWAGGER_ENABLED?: string;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/, {
    message:
      'REPORT_DEFAULT_CURRENCY must be a 3-letter uppercase ISO 4217 currency code',
  })
  @IsSupportedCurrency({
    message: 'REPORT_DEFAULT_CURRENCY must be a valid ISO 4217 currency code',
  })
  REPORT_DEFAULT_CURRENCY?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'REPORT_PDF_MAX_TRANSACTIONS must be a positive integer',
  })
  REPORT_PDF_MAX_TRANSACTIONS?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'REPORT_CSV_MAX_TRANSACTIONS must be a positive integer',
  })
  REPORT_CSV_MAX_TRANSACTIONS?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'BULK_TRANSACTIONS_MAX must be a positive integer',
  })
  BULK_TRANSACTIONS_MAX?: string;

  @IsOptional()
  @IsIn(['smtp', 'console'], {
    message: 'EMAIL_TRANSPORT must be one of: smtp, console',
  })
  EMAIL_TRANSPORT?: string;

  @IsOptional()
  @IsString({ message: 'SMTP_HOST must be a string' })
  SMTP_HOST?: string;

  @IsOptional()
  @IsPort({ message: 'SMTP_PORT must be a valid port number' })
  SMTP_PORT?: string;

  @IsOptional()
  @Matches(/^(true|false)$/i, {
    message: 'SMTP_SECURE must be true or false',
  })
  SMTP_SECURE?: string;

  @IsOptional()
  @IsString({ message: 'SMTP_USER must be a string' })
  SMTP_USER?: string;

  @IsOptional()
  @IsString({ message: 'SMTP_PASS must be a string' })
  SMTP_PASS?: string;

  // Alias used by the Google app-password setup.
  @IsOptional()
  @IsString({ message: 'SMTP_PASSWORD must be a string' })
  SMTP_PASSWORD?: string;

  @IsOptional()
  @IsString({ message: 'EMAIL_FROM must be a string' })
  EMAIL_FROM?: string;

  @IsOptional()
  @IsString({ message: 'EMAIL_REPLY_TO must be a string' })
  EMAIL_REPLY_TO?: string;

  @IsOptional()
  @Matches(/^https?:\/\/[^/\s]+$/, {
    message: 'APP_URL must be an http(s) URL without a trailing slash or path',
  })
  APP_URL?: string;

  @IsOptional()
  @IsString({ message: 'APP_NAME must be a string' })
  APP_NAME?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'EMAIL_SEND_TIMEOUT_MS must be a positive integer',
  })
  EMAIL_SEND_TIMEOUT_MS?: string;

  // --- Login OTP, trusted devices and password reset -------------------------

  @IsOptional()
  @Matches(/^(true|false)$/i, {
    message: 'OTP_REQUIRED must be true or false',
  })
  OTP_REQUIRED?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'OTP_TTL_MINUTES must be a positive integer',
  })
  OTP_TTL_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'RESET_CODE_TTL_MINUTES must be a positive integer',
  })
  RESET_CODE_TTL_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'OTP_MAX_ATTEMPTS must be a positive integer',
  })
  OTP_MAX_ATTEMPTS?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'OTP_RESEND_COOLDOWN_SECONDS must be a positive integer',
  })
  OTP_RESEND_COOLDOWN_SECONDS?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'OTP_MAX_RESENDS must be a positive integer',
  })
  OTP_MAX_RESENDS?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'TRUSTED_DEVICE_DAYS must be a positive integer',
  })
  TRUSTED_DEVICE_DAYS?: string;

  @IsOptional()
  @IsString({ message: 'AUTH_CODE_HMAC_SECRET must be a string' })
  @MinLength(32, {
    message: 'AUTH_CODE_HMAC_SECRET must be at least 32 characters long',
  })
  AUTH_CODE_HMAC_SECRET?: string;

  @IsOptional()
  @Matches(/^\d+$/, {
    message: 'TRUST_PROXY_HOPS must be a non-negative integer',
  })
  TRUST_PROXY_HOPS?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_LOGIN_FAILURE_LIMIT must be a positive integer',
  })
  AUTH_LOGIN_FAILURE_LIMIT?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_LOGIN_FAILURE_WINDOW_MINUTES must be a positive integer',
  })
  AUTH_LOGIN_FAILURE_WINDOW_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_LOGIN_IP_LIMIT must be a positive integer',
  })
  AUTH_LOGIN_IP_LIMIT?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_LOGIN_IP_WINDOW_MINUTES must be a positive integer',
  })
  AUTH_LOGIN_IP_WINDOW_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_VERIFY_OTP_IP_LIMIT must be a positive integer',
  })
  AUTH_VERIFY_OTP_IP_LIMIT?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_VERIFY_OTP_IP_WINDOW_MINUTES must be a positive integer',
  })
  AUTH_VERIFY_OTP_IP_WINDOW_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_FORGOT_PASSWORD_EMAIL_LIMIT must be a positive integer',
  })
  AUTH_FORGOT_PASSWORD_EMAIL_LIMIT?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message:
      'AUTH_FORGOT_PASSWORD_EMAIL_WINDOW_MINUTES must be a positive integer',
  })
  AUTH_FORGOT_PASSWORD_EMAIL_WINDOW_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_FORGOT_PASSWORD_IP_LIMIT must be a positive integer',
  })
  AUTH_FORGOT_PASSWORD_IP_LIMIT?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_FORGOT_PASSWORD_IP_WINDOW_MINUTES must be a positive integer',
  })
  AUTH_FORGOT_PASSWORD_IP_WINDOW_MINUTES?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_RESET_PASSWORD_IP_LIMIT must be a positive integer',
  })
  AUTH_RESET_PASSWORD_IP_LIMIT?: string;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'AUTH_RESET_PASSWORD_IP_WINDOW_MINUTES must be a positive integer',
  })
  AUTH_RESET_PASSWORD_IP_WINDOW_MINUTES?: string;
}

/**
 * Validates environment variables at startup. Error messages contain only
 * configuration problems, never the configured values.
 */
export function validateEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const validated = plainToInstance(EnvironmentVariables, config);
  const errors = validateSync(validated, { skipMissingProperties: false });

  if (errors.length > 0) {
    const details = errors
      .map((error) => {
        const constraints = error.constraints
          ? Object.values(error.constraints)
          : ['is invalid'];
        return `${error.property}: ${constraints.join(', ')}`;
      })
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  // Conditional rules (production requirements, SMTP completeness) live here
  // because class-validator cannot express them per-environment cleanly.
  validateEmailEnvironment(config);
  validateAuthEnvironment(config);

  return config;
}
