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

  return config;
}
