import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ApiErrorItemDto {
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
