import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from './login.dto.js';

describe('LoginDto', () => {
  const payload = {
    email: 'oreste@example.com',
    password: 'SecurePassword123!',
  };

  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(LoginDto, input);
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const fields = errors.flatMap((error) =>
      Object.values(error.constraints ?? {}).map((message) => ({
        field: error.property,
        message,
      })),
    );

    return { dto, errors, fields };
  };

  it('accepts a valid login payload', async () => {
    const { errors } = await validateDto(payload);

    expect(errors).toHaveLength(0);
  });

  it('trims and lowercases the email without altering the password', async () => {
    const { dto, errors } = await validateDto({
      email: '  Oreste@Example.COM  ',
      password: ' password with spaces ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.email).toBe('oreste@example.com');
    expect(dto.password).toBe(' password with spaces ');
  });

  it('rejects an invalid or missing email', async () => {
    const invalid = await validateDto({ ...payload, email: 'not-an-email' });
    expect(invalid.fields).toContainEqual({
      field: 'email',
      message: 'Please provide a valid email address',
    });

    const missing = await validateDto({ password: payload.password });
    expect(missing.errors.map((error) => error.property)).toEqual(['email']);
  });

  it('rejects a missing, non-string or empty password', async () => {
    const missing = await validateDto({ email: payload.email });
    expect(missing.fields).toContainEqual({
      field: 'password',
      message: 'Password is required',
    });

    const empty = await validateDto({ ...payload, password: '' });
    expect(empty.fields).toContainEqual({
      field: 'password',
      message: 'Password is required',
    });

    const nonString = await validateDto({ ...payload, password: 12345678 });
    expect(nonString.fields).toContainEqual({
      field: 'password',
      message: 'Password must be a string',
    });
  });

  it('rejects oversized credentials', async () => {
    const longEmail = await validateDto({
      ...payload,
      email: `${'a'.repeat(250)}@example.com`,
    });
    expect(longEmail.fields).toContainEqual({
      field: 'email',
      message: 'Email must not exceed 255 characters',
    });

    const longPassword = await validateDto({
      ...payload,
      password: 'a'.repeat(129),
    });
    expect(longPassword.fields).toContainEqual({
      field: 'password',
      message: 'Password must not exceed 128 characters',
    });
  });

  it('rejects unexpected properties', async () => {
    const { fields } = await validateDto({ ...payload, rememberMe: true });

    expect(fields).toContainEqual({
      field: 'rememberMe',
      message: 'property rememberMe should not exist',
    });
  });
});
