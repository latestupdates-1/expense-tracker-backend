import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class VerifyOtpDto {
  @ApiProperty({
    description:
      '6-digit verification code from the email. Spaces and hyphens are ignored.',
    example: '123456',
  })
  @IsString({ message: 'Code must be a string' })
  @IsNotEmpty({ message: 'Code is required' })
  code: string;

  @ApiPropertyOptional({
    description:
      'When true, remember this device and skip the email code on future logins from it until the device expires or the password is reset.',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'rememberDevice must be a boolean' })
  rememberDevice?: boolean;
}
