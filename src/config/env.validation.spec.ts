import { validateEnvironment } from './env.validation.js';

describe('validateEnvironment', () => {
  const valid = {
    DATABASE_URL:
      'postgresql://user:password@localhost:5432/expense_tracker?schema=public',
    FRONTEND_URL: 'http://localhost:5173',
    JWT_SECRET: 'a-very-long-and-random-secret-value-for-tests-only',
    JWT_EXPIRES_IN: '1h',
  };

  it('accepts required variables and optional values', () => {
    expect(
      validateEnvironment({
        ...valid,
        PORT: '3000',
        NODE_ENV: 'development',
        SWAGGER_ENABLED: 'true',
      }),
    ).toEqual({
      ...valid,
      PORT: '3000',
      NODE_ENV: 'development',
      SWAGGER_ENABLED: 'true',
    });
  });

  it('accepts comma-separated frontend origins', () => {
    expect(
      validateEnvironment({
        ...valid,
        FRONTEND_URL: 'http://localhost:5173, https://app.example.com',
      }),
    ).toBeDefined();
  });

  it('rejects missing DATABASE_URL', () => {
    const rest = { ...valid };
    delete (rest as Partial<typeof valid>).DATABASE_URL;
    expect(() => validateEnvironment(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-PostgreSQL DATABASE_URL without echoing its value', () => {
    let message = '';
    try {
      validateEnvironment({
        ...valid,
        DATABASE_URL: 'mysql://user:super-secret@localhost/db',
      });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/DATABASE_URL/);
    expect(message).not.toContain('super-secret');
  });

  it('rejects an invalid FRONTEND_URL', () => {
    expect(() =>
      validateEnvironment({ ...valid, FRONTEND_URL: 'localhost:5173' }),
    ).toThrow(/FRONTEND_URL/);
  });

  it('rejects a missing or too-short JWT_SECRET without echoing it', () => {
    const withoutSecret = { ...valid };
    delete (withoutSecret as Partial<typeof valid>).JWT_SECRET;
    expect(() => validateEnvironment(withoutSecret)).toThrow(/JWT_SECRET/);

    let message = '';
    try {
      validateEnvironment({ ...valid, JWT_SECRET: 'too-short-secret' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain('too-short-secret');
  });

  it('rejects whitespace in JWT_SECRET', () => {
    expect(() =>
      validateEnvironment({
        ...valid,
        JWT_SECRET: 'a-very-long-secret-with space-inside-it-123456',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('rejects an invalid JWT_EXPIRES_IN', () => {
    expect(() =>
      validateEnvironment({ ...valid, JWT_EXPIRES_IN: 'forever' }),
    ).toThrow(/JWT_EXPIRES_IN/);
    expect(() =>
      validateEnvironment({ ...valid, JWT_EXPIRES_IN: '0s' }),
    ).toThrow(/JWT_EXPIRES_IN/);
  });

  it('rejects invalid optional values', () => {
    expect(() => validateEnvironment({ ...valid, PORT: '99999' })).toThrow(
      /PORT/,
    );
    expect(() =>
      validateEnvironment({ ...valid, NODE_ENV: 'staging' }),
    ).toThrow(/NODE_ENV/);
    expect(() =>
      validateEnvironment({ ...valid, SWAGGER_ENABLED: 'yes' }),
    ).toThrow(/SWAGGER_ENABLED/);
  });
});
