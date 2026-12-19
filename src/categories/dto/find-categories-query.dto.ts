import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { TransactionType } from '../../generated/prisma/client.js';

export class FindCategoriesQueryDto {
  @ApiPropertyOptional({
    description: 'Return only categories of this type',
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
