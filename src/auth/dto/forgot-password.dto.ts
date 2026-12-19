import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';
import { EMAIL_MAX_LENGTH } from './register.dto.js';
import { normalizeEmail } from './transformers.js';

export class ForgotPasswordDto {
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
}
