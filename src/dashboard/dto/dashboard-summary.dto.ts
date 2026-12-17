import { ApiProperty } from '@nestjs/swagger';

/** Financial totals for the authenticated user, serialized as decimal strings. */
export class DashboardSummaryDto {
  @ApiProperty({
    description:
      'Sum of all INCOME transactions owned by the authenticated user (two-decimal string)',
    example: '3000.00',
    type: String,
  })
  totalIncome: string;

  @ApiProperty({
    description:
      'Sum of all EXPENSE transactions owned by the authenticated user (two-decimal string)',
    example: '125.50',
    type: String,
  })
  totalExpenses: string;

  @ApiProperty({
    description:
      'All-time balance: totalIncome minus totalExpenses (two-decimal string)',
    example: '2874.50',
    type: String,
  })
  balance: string;

  @ApiProperty({
    description:
      'Sum of INCOME transactions in the current calendar month (UTC), as a two-decimal string',
    example: '2500.00',
    type: String,
  })
  monthlyIncome: string;

  @ApiProperty({
    description:
      'Sum of EXPENSE transactions in the current calendar month (UTC), as a two-decimal string',
    example: '25.50',
    type: String,
  })
  monthlyExpenses: string;

  @ApiProperty({
    description:
      'Current-month balance: monthlyIncome minus monthlyExpenses (two-decimal string)',
    example: '2474.50',
    type: String,
  })
  monthlyBalance: string;
}
