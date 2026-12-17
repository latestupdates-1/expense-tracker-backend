import { ApiProperty } from '@nestjs/swagger';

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
}

export class LoginResponseDto {
  @ApiProperty({ type: LoginUserResponseDto })
  user: LoginUserResponseDto;
}
