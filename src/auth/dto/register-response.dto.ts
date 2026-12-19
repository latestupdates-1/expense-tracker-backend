import { ApiProperty } from '@nestjs/swagger';

/** Sanitized user data safe to return to API clients. Never includes credentials. */
export class UserResponseDto {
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
    description: 'Account creation timestamp',
    example: '2026-12-17T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  createdAt: Date;
}

export class RegisterResponseDto {
  @ApiProperty({ type: UserResponseDto })
  user: UserResponseDto;
}
