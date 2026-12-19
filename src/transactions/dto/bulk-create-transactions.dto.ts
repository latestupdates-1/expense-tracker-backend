import { ApiProperty } from '@nestjs/swagger';
import { IsArray } from 'class-validator';
import { CreateTransactionDto } from './create-transaction.dto.js';

/**
 * Top-level payload for `POST /transactions/bulk`.
 *
 * Only the container is validated here: each row is validated with the exact
 * single-create rules by `validateCreateTransactionInput` so the bulk endpoint
 * can collect every row error with its index instead of failing on the first
 * one.
 */
export class BulkCreateTransactionsDto {
  @ApiProperty({
    description:
      'Transactions to create in submitted order. Accepts 1 to BULK_TRANSACTIONS_MAX rows (default 50).',
    type: [CreateTransactionDto],
    minItems: 1,
    maxItems: 50,
  })
  @IsArray({ message: 'Transactions must be an array' })
  transactions: unknown[];
}
