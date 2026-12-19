import { ApiProperty } from '@nestjs/swagger';
import { DateFormat } from '../../generated/prisma/client.js';

/** Minimal sanitized user data returned by login. */
export class LoginUserResponseDto {
  @ApiProperty({
    description: 'User ID',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
  })
  id: string;

  @ApiProperty({
    description: 'Full name',
    example: 'Ngabo Oreste',
  })
  name: string;

  @ApiProperty({
    description: 'Normalized email address',
    example: 'oreste@example.com',
  })
  email: string;

  @ApiProperty({
    description:
      'Primary ISO 4217 currency code. Null until onboarding chooses one.',
    example: 'RWF',
    type: String,
    nullable: true,
  })
  currency: string | null;

  @ApiProperty({
    description: 'Optional ISO 3166-1 alpha-2 country or region code',
    example: 'RW',
    type: String,
    nullable: true,
  })
  countryCode: string | null;

  @ApiProperty({
    description: 'Preferred date format',
    enum: DateFormat,
    enumName: 'DateFormat',
    example: DateFormat.DD_MM_YYYY,
  })
  dateFormat: DateFormat;

  @ApiProperty({
    description:
      'True once onboarding is complete. Clients should send false values to /onboarding.',
    example: false,
  })
  onboardingCompleted: boolean;
}

export class LoginResponseDto {
  @ApiProperty({ type: LoginUserResponseDto })
  user: LoginUserResponseDto;
}
