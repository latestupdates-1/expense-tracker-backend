import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';

export const RECENT_TRANSACTIONS_DEFAULT_LIMIT = 5;
export const RECENT_TRANSACTIONS_MAX_LIMIT = 20;

export class RecentTransactionsQueryDto {
  @ApiPropertyOptional({
    description: `Maximum number of recent transactions to return (1-${RECENT_TRANSACTIONS_MAX_LIMIT}). Defaults to ${RECENT_TRANSACTIONS_DEFAULT_LIMIT}.`,
    example: RECENT_TRANSACTIONS_DEFAULT_LIMIT,
    type: Number,
    minimum: 1,
    maximum: RECENT_TRANSACTIONS_MAX_LIMIT,
    default: RECENT_TRANSACTIONS_DEFAULT_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit must be an integer' })
  @Min(1, { message: 'Limit must be at least 1' })
  @Max(RECENT_TRANSACTIONS_MAX_LIMIT, {
    message: `Limit must not exceed ${RECENT_TRANSACTIONS_MAX_LIMIT}`,
  })
  limit?: number;

  @ApiPropertyOptional({
    description:
      'Return only transactions of this type. Omit to include both INCOME and EXPENSE transactions.',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  @IsOptional()
  @IsEnum(TransactionType, {
    message: 'Type must be one of: INCOME, EXPENSE',
  })
  type?: TransactionType;
}
