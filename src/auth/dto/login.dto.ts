import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { EMAIL_MAX_LENGTH, PASSWORD_MAX_LENGTH } from './register.dto.js';
import { normalizeEmail } from './transformers.js';

export class LoginDto {
  @ApiProperty({
    description:
      'Registered email address. Normalized to lowercase before lookup.',
    example: 'oreste@example.com',
    format: 'email',
    maxLength: EMAIL_MAX_LENGTH,
  })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @MaxLength(EMAIL_MAX_LENGTH, {
    message: `Email must not exceed ${EMAIL_MAX_LENGTH} characters`,
  })
  email: string;

  @ApiProperty({
    description: 'Account password',
    example: 'SecurePassword123!',
    format: 'password',
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString({ message: 'Password must be a string' })
  @IsNotEmpty({ message: 'Password is required' })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`,
  })
  password: string;
}
