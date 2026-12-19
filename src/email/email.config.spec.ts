import type { ConfigService } from '@nestjs/config';
import { validateEnvironment } from '../config/env.validation.js';
import { getAppName, getAppUrl, resolveEmailConfig } from './email.config.js';

const baseEnv = {
  DATABASE_URL:
    'postgresql://user:password@localhost:5432/expense_tracker?schema=public',
  FRONTEND_URL: 'http://localhost:5173,http://localhost:3001',
  JWT_SECRET: 'a-very-long-and-random-secret-value-for-tests-only',
  JWT_EXPIRES_IN: '1h',
};

const productionSmtpEnv = {
  ...baseEnv,
  NODE_ENV: 'production',
  AUTH_CODE_HMAC_SECRET: 'a-production-auth-code-hmac-secret-for-tests-only',
  EMAIL_TRANSPORT: 'smtp',
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_USER: 'sender@gmail.com',
  SMTP_PASS: 'app-password',
  EMAIL_FROM: 'My Finance <sender@gmail.com>',
  APP_URL: 'https://app.example.com',
};

function createConfigService(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('email configuration', () => {
  it('defaults to the console transport and development values', () => {
    expect(validateEnvironment({ ...baseEnv })).toBeDefined();

    const config = resolveEmailConfig(createConfigService(baseEnv));
    expect(config).toMatchObject({
      nodeEnv: 'development',
      transport: 'console',
      appName: 'My Finance',
      from: 'My Finance <no-reply@myfinance.local>',
      appUrl: 'http://localhost:5173',
      sendTimeoutMs: 10000,
    });
    expect(config.smtp).toBeUndefined();
    expect(config.replyTo).toBeUndefined();
  });

  it('reads APP_NAME, APP_URL, EMAIL_REPLY_TO and EMAIL_SEND_TIMEOUT_MS', () => {
    const env = {
      ...baseEnv,
      APP_NAME: 'Acme Finance',
      APP_URL: 'https://finance.example.com',
      EMAIL_REPLY_TO: 'support@example.com',
      EMAIL_SEND_TIMEOUT_MS: '5000',
    };
    expect(validateEnvironment(env)).toBeDefined();

    const config = resolveEmailConfig(createConfigService(env));
    expect(config).toMatchObject({
      appName: 'Acme Finance',
      from: 'Acme Finance <no-reply@myfinance.local>',
      appUrl: 'https://finance.example.com',
      replyTo: 'support@example.com',
      sendTimeoutMs: 5000,
    });

    const configService = createConfigService(env);
    expect(getAppName(configService)).toBe('Acme Finance');
    expect(getAppUrl(configService)).toBe('https://finance.example.com');
  });

  it('accepts SMTP_PASSWORD as an alias for SMTP_PASS', () => {
    const rest = { ...productionSmtpEnv } as Partial<typeof productionSmtpEnv>;
    delete rest.SMTP_PASS;
    const env = { ...rest, SMTP_PASSWORD: 'google-app-password' };

    expect(() => validateEnvironment(env)).not.toThrow();

    const config = resolveEmailConfig(createConfigService(env));
    expect(config.transport).toBe('smtp');
    expect(config.smtp).toEqual({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      user: 'sender@gmail.com',
      pass: 'google-app-password',
    });
  });

  it('prefers SMTP_PASS when both password variables are present', () => {
    const env = {
      ...productionSmtpEnv,
      SMTP_PASSWORD: 'alias-password',
      SMTP_PASS: 'primary-password',
    };

    const config = resolveEmailConfig(createConfigService(env));
    expect(config.smtp?.pass).toBe('primary-password');
  });

  it('accepts a complete production SMTP configuration', () => {
    expect(validateEnvironment({ ...productionSmtpEnv })).toBeDefined();
    expect(() =>
      resolveEmailConfig(createConfigService(productionSmtpEnv)),
    ).not.toThrow();
  });

  it('requires AUTH_CODE_HMAC_SECRET in production', () => {
    expect(() =>
      validateEnvironment({
        ...baseEnv,
        NODE_ENV: 'production',
        EMAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'sender@gmail.com',
        SMTP_PASS: 'app-password',
        EMAIL_FROM: 'My Finance <sender@gmail.com>',
        APP_URL: 'https://app.example.com',
      }),
    ).toThrow(/AUTH_CODE_HMAC_SECRET/);
  });

  it('requires EMAIL_TRANSPORT in production', () => {
    expect(() =>
      validateEnvironment({
        ...baseEnv,
        NODE_ENV: 'production',
        APP_URL: 'https://app.example.com',
      }),
    ).toThrow(/EMAIL_TRANSPORT is required in production/);
  });

  it('refuses the console transport in production', () => {
    expect(() =>
      validateEnvironment({
        ...baseEnv,
        NODE_ENV: 'production',
        EMAIL_TRANSPORT: 'console',
        APP_URL: 'https://app.example.com',
      }),
    ).toThrow(/EMAIL_TRANSPORT=console is not allowed in production/);
  });

  it('requires APP_URL in production', () => {
    const env = { ...productionSmtpEnv } as Partial<typeof productionSmtpEnv>;
    delete env.APP_URL;

    expect(() => validateEnvironment(env)).toThrow(
      /APP_URL is required in production/,
    );
  });

  it('lists the required SMTP variables without echoing values', () => {
    let message = '';
    try {
      validateEnvironment({
        ...baseEnv,
        NODE_ENV: 'production',
        EMAIL_TRANSPORT: 'smtp',
        APP_URL: 'https://app.example.com',
        SMTP_SECRET_LOOKALIKE: 'should-not-leak',
      });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/SMTP_HOST/);
    expect(message).toMatch(/SMTP_PORT/);
    expect(message).toMatch(/SMTP_USER/);
    expect(message).toMatch(/SMTP_PASS \(or SMTP_PASSWORD\)/);
    expect(message).toMatch(/EMAIL_FROM/);
    expect(message).not.toContain('should-not-leak');
  });

  it('requires EMAIL_FROM and a password when SMTP is selected', () => {
    const withoutFrom = {
      ...productionSmtpEnv,
    } as Partial<typeof productionSmtpEnv>;
    delete withoutFrom.EMAIL_FROM;
    expect(() => validateEnvironment(withoutFrom)).toThrow(/EMAIL_FROM/);

    const withoutPassword = {
      ...productionSmtpEnv,
    } as Partial<typeof productionSmtpEnv>;
    delete withoutPassword.SMTP_PASS;
    expect(() => validateEnvironment(withoutPassword)).toThrow(
      /SMTP_PASS \(or SMTP_PASSWORD\)/,
    );
  });

  it('rejects invalid transport, SMTP and email values with clear messages', () => {
    expect(() =>
      validateEnvironment({ ...baseEnv, EMAIL_TRANSPORT: 'ses' }),
    ).toThrow(/EMAIL_TRANSPORT must be one of: smtp, console/);
    expect(() =>
      validateEnvironment({ ...baseEnv, APP_URL: 'not-a-url' }),
    ).toThrow(/APP_URL/);
    expect(() =>
      validateEnvironment({
        ...baseEnv,
        APP_URL: 'https://app.example.com/',
      }),
    ).toThrow(/APP_URL/);
    expect(() =>
      validateEnvironment({ ...baseEnv, EMAIL_FROM: 'not-an-email' }),
    ).toThrow(/EMAIL_FROM must contain a valid email address/);
    expect(() =>
      validateEnvironment({ ...baseEnv, EMAIL_REPLY_TO: 'not-an-email' }),
    ).toThrow(/EMAIL_REPLY_TO must contain a valid email address/);
    expect(() =>
      validateEnvironment({ ...baseEnv, EMAIL_SEND_TIMEOUT_MS: '0' }),
    ).toThrow(/EMAIL_SEND_TIMEOUT_MS/);
    expect(() =>
      validateEnvironment({ ...baseEnv, SMTP_SECURE: 'maybe' }),
    ).toThrow(/SMTP_SECURE/);
    expect(() =>
      validateEnvironment({ ...baseEnv, SMTP_PORT: '99999' }),
    ).toThrow(/SMTP_PORT/);
    expect(() =>
      validateEnvironment({ ...baseEnv, APP_NAME: '' }),
    ).not.toThrow();
  });

  it('falls back to the first FRONTEND_URL origin for links in development', () => {
    const configService = createConfigService({
      FRONTEND_URL: 'https://web.example.com/,http://localhost:3001',
    });

    expect(getAppUrl(configService)).toBe('https://web.example.com');
    expect(getAppName(configService)).toBe('My Finance');
  });
});
