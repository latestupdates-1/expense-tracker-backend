import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from './register.dto.js';
import { normalizeEmail } from './transformers.js';

export class ResetPasswordDto {
  @ApiProperty({
    description:
      'Email address of the account. Normalized to lowercase before lookup.',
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
    description:
      '6-digit code from the password reset email. Spaces and hyphens are ignored.',
    example: '123456',
  })
  @IsString({ message: 'Code must be a string' })
  @IsNotEmpty({ message: 'Code is required' })
  code: string;

  @ApiProperty({
    description:
      'New password. Must contain at least one uppercase letter, one lowercase letter, one number and one special character.',
    example: 'NewSecurePassword123!',
    format: 'password',
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString({ message: 'Password must be a string' })
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
  })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`,
  })
  @Matches(/[A-Z]/, {
    message: 'Password must contain at least one uppercase letter',
  })
  @Matches(/[a-z]/, {
    message: 'Password must contain at least one lowercase letter',
  })
  @Matches(/[0-9]/, {
    message: 'Password must contain at least one number',
  })
  @Matches(/[^A-Za-z0-9\s]/, {
    message: 'Password must contain at least one special character',
  })
  newPassword: string;
}
