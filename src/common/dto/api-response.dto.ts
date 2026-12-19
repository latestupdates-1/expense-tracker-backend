import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ApiErrorItemDto {
  @ApiPropertyOptional({
    description:
      'Zero-based index of the invalid item when the error belongs to an array in a bulk request',
    example: 2,
  })
  index?: number;

  @ApiProperty({
    description: 'Field or resource the error relates to',
    example: 'email',
  })
  field: string;

  @ApiProperty({
    description: 'Human-readable explanation of the problem',
    example: 'Please provide a valid email address',
  })
  message: string;
}

export class ApiErrorResponseDto {
  @ApiProperty({
    description: 'Always false for error responses',
    example: false,
  })
  success: boolean;

  @ApiProperty({
    description: 'Human-readable summary of the error',
    example: 'Validation failed',
  })
  message: string;

  @ApiPropertyOptional({
    description: 'Field-level error details when applicable',
    type: [ApiErrorItemDto],
  })
  errors?: ApiErrorItemDto[];

  @ApiPropertyOptional({
    description:
      'Machine-readable error code when the endpoint defines one (for example NO_DATA or TOO_MANY_TRANSACTIONS)',
    example: 'NO_DATA',
  })
  code?: string;

  @ApiPropertyOptional({
    description:
      'Machine-readable error details for auth endpoints, such as code, attemptsRemaining or retryAfterSeconds',
    type: Object,
    example: { code: 'OTP_INVALID', attemptsRemaining: 3 },
  })
  data?: Record<string, unknown>;
}

export class ApiSuccessResponseDto {
  @ApiProperty({
    description: 'Always true for successful responses',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: 'Human-readable result message',
    example: 'Request completed successfully',
  })
  message: string;

  @ApiProperty({
    description: 'Operation-specific response payload',
    example: {},
    type: Object,
  })
  data: Record<string, unknown>;
}
