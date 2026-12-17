import { ApiProperty } from '@nestjs/swagger';
import { TransactionDto } from '../../transactions/dto/transaction-response.dto.js';

/** The authenticated user's latest transactions in dashboard order. */
export class RecentTransactionsDto {
  @ApiProperty({
    description:
      'Recent transactions ordered by transactionDate descending, then createdAt descending (with id descending as a final deterministic tie-breaker). Amounts are two-decimal strings; uncategorized transactions have categoryId and category set to null.',
    type: [TransactionDto],
  })
  transactions: TransactionDto[];
}
