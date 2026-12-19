import { TransactionType } from '../generated/prisma/client.js';

export interface DefaultCategoryDefinition {
  readonly name: string;
  readonly type: TransactionType;
}

/**
 * Predefined categories created for each new user. They are copied per user
 * (never shared) and inserted with `skipDuplicates`, so the composite unique
 * constraint `(userId, name, type)` confirms idempotency.
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategoryDefinition[] = [
  { name: 'Salary', type: TransactionType.INCOME },
  { name: 'Freelancing', type: TransactionType.INCOME },
  { name: 'Business', type: TransactionType.INCOME },
  { name: 'Investments', type: TransactionType.INCOME },
  { name: 'Other Income', type: TransactionType.INCOME },
  { name: 'Food', type: TransactionType.EXPENSE },
  { name: 'Transport', type: TransactionType.EXPENSE },
  { name: 'Housing', type: TransactionType.EXPENSE },
  { name: 'Healthcare', type: TransactionType.EXPENSE },
  { name: 'Education', type: TransactionType.EXPENSE },
  { name: 'Shopping', type: TransactionType.EXPENSE },
  { name: 'Entertainment', type: TransactionType.EXPENSE },
  { name: 'Utilities', type: TransactionType.EXPENSE },
  { name: 'Other Expenses', type: TransactionType.EXPENSE },
];
