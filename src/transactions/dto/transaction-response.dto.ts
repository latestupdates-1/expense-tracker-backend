import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '../../generated/prisma/client.js';

/** Minimal category information embedded in transaction responses. */
export class TransactionCategoryDto {
  @ApiProperty({
    description: 'Category ID',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    type: String,
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Category name',
    example: 'Food',
  })
  name: string;

  @ApiProperty({
    description: 'Category type, always matching the transaction type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  type: TransactionType;
}

/** Sanitized transaction data returned to API clients. */
export class TransactionDto {
  @ApiProperty({
    description: 'Transaction ID',
    example: '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
    type: String,
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Transaction description',
    example: 'Lunch with the team',
  })
  description: string;

  @ApiProperty({
    description:
      'Monetary amount serialized as a decimal string with two decimal places',
    example: '25.50',
    type: String,
  })
  amount: string;

  @ApiProperty({
    description: 'Transaction type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  type: TransactionType;

  @ApiProperty({
    description: 'Transaction date in YYYY-MM-DD format',
    example: '2026-12-17',
    type: String,
    format: 'date',
  })
  transactionDate: string;

  @ApiProperty({
    description: 'Category ID, or null when the transaction is uncategorized',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    type: String,
    format: 'uuid',
    nullable: true,
  })
  categoryId: string | null;

  @ApiProperty({
    description:
      'Linked category summary, or null when the transaction is uncategorized',
    type: TransactionCategoryDto,
    nullable: true,
  })
  category: TransactionCategoryDto | null;

  @ApiProperty({
    description: 'Transaction creation timestamp',
    example: '2026-12-17T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  createdAt: Date;

  @ApiProperty({
    description: 'Transaction last update timestamp',
    example: '2026-12-17T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  updatedAt: Date;
}

export class TransactionResponseDto {
  @ApiProperty({ type: TransactionDto })
  transaction: TransactionDto;
}

export class TransactionListResponseDto {
  @ApiProperty({
    description: 'Transactions matching the filters for the requested page',
    type: [TransactionDto],
  })
  transactions: TransactionDto[];

  @ApiProperty({
    description: 'Total number of transactions matching the filters',
    example: 1,
  })
  total: number;

  @ApiProperty({
    description: 'Current page number',
    example: 1,
  })
  page: number;

  @ApiProperty({
    description: 'Maximum number of transactions per page (page size)',
    example: 20,
  })
  limit: number;

  @ApiProperty({
    description:
      'Total number of pages for the matching transactions (0 when there are no matches)',
    example: 1,
  })
  totalPages: number;
}

export class BulkCreateTransactionsResponseDto {
  @ApiProperty({
    description: 'Number of transactions created in this request',
    example: 3,
  })
  count: number;

  @ApiProperty({
    description: 'Created transactions in the same order they were submitted',
    type: [TransactionDto],
  })
  transactions: TransactionDto[];
}
