import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  RegisterDto,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  NAME_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from './register.dto.js';

describe('RegisterDto', () => {
  const payload = {
    name: 'Ngabo Oreste',
    email: 'oreste@example.com',
    password: 'SecurePassword123!',
  };

  const validateDto = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(RegisterDto, input);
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

  it('accepts a valid payload', async () => {
    const { errors } = await validateDto(payload);

    expect(errors).toHaveLength(0);
  });

  it('trims the name and normalizes the email to lowercase', async () => {
    const { dto, errors } = await validateDto({
      ...payload,
      name: '  Ngabo Oreste  ',
      email: '  Oreste@Example.COM  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Ngabo Oreste');
    expect(dto.email).toBe('oreste@example.com');
  });

  it('does not trim or alter the password', async () => {
    const password = '  SecurePassword123!  ';
    const { dto, errors } = await validateDto({ ...payload, password });

    expect(errors).toHaveLength(0);
    expect(dto.password).toBe(password);
  });

  it('rejects a missing or invalid email', async () => {
    const invalid = await validateDto({ ...payload, email: 'not-an-email' });
    expect(invalid.errors.map((error) => error.property)).toEqual(['email']);

    const missing = await validateDto({
      name: payload.name,
      password: payload.password,
    });
    expect(missing.errors.map((error) => error.property)).toEqual(['email']);
  });

  it('rejects names shorter than the trimmed minimum or longer than the maximum', async () => {
    const short = await validateDto({ ...payload, name: ' A ' });
    expect(short.fields).toContainEqual({
      field: 'name',
      message: `Name must be at least ${NAME_MIN_LENGTH} characters long`,
    });

    const long = await validateDto({
      ...payload,
      name: 'a'.repeat(NAME_MAX_LENGTH + 1),
    });
    expect(long.fields).toContainEqual({
      field: 'name',
      message: `Name must not exceed ${NAME_MAX_LENGTH} characters`,
    });
  });

  it('rejects emails longer than the maximum', async () => {
    const { fields } = await validateDto({
      ...payload,
      email: `${'a'.repeat(EMAIL_MAX_LENGTH - 10)}@example.com`,
    });

    expect(fields).toContainEqual({
      field: 'email',
      message: `Email must not exceed ${EMAIL_MAX_LENGTH} characters`,
    });
  });

  it.each([
    [
      'too short',
      'Short1!',
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
    ],
    [
      'too long',
      `Aa1!${'a'.repeat(PASSWORD_MAX_LENGTH)}`,
      `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`,
    ],
    [
      'without uppercase',
      'lowercase123!',
      'Password must contain at least one uppercase letter',
    ],
    [
      'without lowercase',
      'UPPERCASE123!',
      'Password must contain at least one lowercase letter',
    ],
    [
      'without a number',
      'NoNumbersHere!',
      'Password must contain at least one number',
    ],
    [
      'without a special character',
      'NoSpecial12345',
      'Password must contain at least one special character',
    ],
    [
      'with whitespace as the only symbol',
      'NoSpecial 12345',
      'Password must contain at least one special character',
    ],
  ])('rejects a weak password (%s)', async (_label, password, message) => {
    const { fields } = await validateDto({ ...payload, password });

    expect(fields).toContainEqual({ field: 'password', message });
  });

  it('rejects missing required fields', async () => {
    const { errors } = await validateDto({});

    expect(errors.map((error) => error.property).sort()).toEqual([
      'email',
      'name',
      'password',
    ]);
  });

  it('rejects unexpected properties', async () => {
    const { fields } = await validateDto({ ...payload, role: 'admin' });

    expect(fields).toContainEqual({
      field: 'role',
      message: 'property role should not exist',
    });
  });
});
