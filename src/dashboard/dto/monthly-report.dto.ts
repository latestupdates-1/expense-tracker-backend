import { ApiProperty } from '@nestjs/swagger';

/** Financial totals for one calendar month, serialized as decimal strings. */
export class MonthlySummaryDto {
  @ApiProperty({
    description: 'Calendar month number (1 = January, 12 = December)',
    example: 1,
    type: Number,
    minimum: 1,
    maximum: 12,
  })
  month: number;

  @ApiProperty({
    description: 'Calendar year of the reported month',
    example: 2026,
    type: Number,
  })
  year: number;

  @ApiProperty({
    description:
      'Sum of INCOME transactions in this month for the authenticated user (two-decimal string)',
    example: '150000.00',
    type: String,
  })
  totalIncome: string;

  @ApiProperty({
    description:
      'Sum of EXPENSE transactions in this month for the authenticated user (two-decimal string)',
    example: '90000.00',
    type: String,
  })
  totalExpenses: string;

  @ApiProperty({
    description:
      'Balance for this month: totalIncome minus totalExpenses (two-decimal string)',
    example: '60000.00',
    type: String,
  })
  balance: string;
}

/** Monthly report for the authenticated user in chronological order. */
export class MonthlyReportDto {
  @ApiProperty({
    description:
      'Monthly summaries in chronological order, starting with January of the selected year. Months with no transactions are included with "0.00" totals.',
    type: [MonthlySummaryDto],
  })
  months: MonthlySummaryDto[];
}
