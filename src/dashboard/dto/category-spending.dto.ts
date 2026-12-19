import { ApiProperty } from '@nestjs/swagger';

/** Expense total and share for one category, serialized as decimal strings. */
export class CategoryExpenseDto {
  @ApiProperty({
    description:
      'Category ID, or null for uncategorized expenses (including transactions whose category was deleted)',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    type: String,
    format: 'uuid',
    nullable: true,
  })
  categoryId: string | null;

  @ApiProperty({
    description: 'Category name, or "Uncategorized" when categoryId is null',
    example: 'Food',
    type: String,
  })
  categoryName: string;

  @ApiProperty({
    description:
      'Sum of EXPENSE transactions in this category for the selected date range (two-decimal string)',
    example: '150.00',
    type: String,
  })
  totalAmount: string;

  @ApiProperty({
    description:
      'Share of total expenses for the selected date range, rounded to two decimal places. A value of "60.00" means 60%; "0.00" is returned when there are no expenses.',
    example: '60.00',
    type: String,
  })
  percentage: string;
}

/** Expense breakdown by category for the authenticated user. */
export class CategorySpendingReportDto {
  @ApiProperty({
    description:
      'Total EXPENSE amount in the selected date range (two-decimal string); "0.00" when there are no expenses',
    example: '400.00',
    type: String,
  })
  totalExpenses: string;

  @ApiProperty({
    description:
      'Expense totals by category ordered by totalAmount descending, then category name ascending. Uncategorized expenses appear as a separate entry with categoryId null when applicable.',
    type: [CategoryExpenseDto],
  })
  categories: CategoryExpenseDto[];
}
