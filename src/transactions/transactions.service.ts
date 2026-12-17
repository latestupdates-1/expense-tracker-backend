import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CATEGORY_NOT_FOUND_MESSAGE } from '../categories/categories.service.js';
import { Prisma, type TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateTransactionDto } from './dto/create-transaction.dto.js';
import {
  FindTransactionsQueryDto,
  TRANSACTION_DEFAULT_SORT_BY,
  TRANSACTION_DEFAULT_SORT_ORDER,
  TRANSACTION_LIST_DEFAULT_LIMIT,
  TRANSACTION_LIST_DEFAULT_PAGE,
} from './dto/find-transactions-query.dto.js';
import type { TransactionDto } from './dto/transaction-response.dto.js';
import { UpdateTransactionDto } from './dto/update-transaction.dto.js';

export const TRANSACTION_SELECT = {
  id: true,
  description: true,
  amount: true,
  type: true,
  transactionDate: true,
  categoryId: true,
  category: {
    select: { id: true, name: true, type: true },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TransactionSelect;

export const CATEGORY_TYPE_MISMATCH_MESSAGE =
  'Category type does not match transaction type';
export const TRANSACTION_NOT_FOUND_MESSAGE = 'Transaction not found';

export type TransactionRecord = Prisma.TransactionGetPayload<{
  select: typeof TRANSACTION_SELECT;
}>;

export interface TransactionResult {
  transaction: TransactionDto;
}

export interface TransactionListResult {
  transactions: TransactionDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Parses a validated YYYY-MM-DD date as UTC midnight (same as storage). */
function parseTransactionDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcards so search text matches literally.
 * Prisma's `contains` wraps the value in `%...%` without escaping wildcards.
 */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Converts a Prisma record into the API shape (Decimal and Date serialized). */
export function serializeTransaction(
  transaction: TransactionRecord,
): TransactionDto {
  return {
    id: transaction.id,
    description: transaction.description,
    // DECIMAL(12, 2) values are returned as fixed two-decimal strings; never
    // expose Decimal objects or binary floating-point numbers to clients.
    amount: transaction.amount.toFixed(2),
    type: transaction.type,
    transactionDate: transaction.transactionDate.toISOString().slice(0, 10),
    categoryId: transaction.categoryId,
    category: transaction.category,
    createdAt: transaction.createdAt,
    updatedAt: transaction.updatedAt,
  };
}

/**
 * Transaction business logic. Every database operation is scoped by the
 * authenticated user's ID; ownership never comes from request input.
 */
@Injectable()
export class TransactionsService {
  constructor(protected readonly prisma: PrismaService) {}

  async create(
    userId: string,
    dto: CreateTransactionDto,
  ): Promise<TransactionResult> {
    const categoryId = dto.categoryId ?? null;

    if (categoryId !== null) {
      const category = await this.prisma.category.findFirst({
        where: { id: categoryId, userId },
        select: { id: true, name: true, type: true },
      });
      if (!category) {
        // Missing and another user's categories are indistinguishable (404).
        throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
      }
      if (category.type !== dto.type) {
        throw new BadRequestException(CATEGORY_TYPE_MISMATCH_MESSAGE);
      }
    }

    try {
      const transaction = await this.prisma.transaction.create({
        data: {
          description: dto.description.trim(),
          // Two-decimal string avoids binary floating-point rounding when the
          // value is stored in DECIMAL(12, 2).
          amount: dto.amount.toFixed(2),
          type: dto.type,
          transactionDate: parseTransactionDate(dto.transactionDate),
          userId,
          categoryId,
        },
        select: TRANSACTION_SELECT,
      });

      return { transaction: serializeTransaction(transaction) };
    } catch (error) {
      if (
        categoryId !== null &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        // The category was deleted or its type changed between the check above
        // and the insert; the composite foreign key rejected the write.
        const category = await this.prisma.category.findFirst({
          where: { id: categoryId, userId },
          select: { type: true },
        });
        if (!category) {
          throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
        }
        throw new BadRequestException(CATEGORY_TYPE_MISMATCH_MESSAGE);
      }
      throw error;
    }
  }

  async findAll(
    userId: string,
    query: FindTransactionsQueryDto,
  ): Promise<TransactionListResult> {
    const page = query.page ?? TRANSACTION_LIST_DEFAULT_PAGE;
    const limit = query.limit ?? TRANSACTION_LIST_DEFAULT_LIMIT;
    const sortBy = query.sortBy ?? TRANSACTION_DEFAULT_SORT_BY;
    const sortOrder = query.sortOrder ?? TRANSACTION_DEFAULT_SORT_ORDER;
    const search = query.search?.trim();

    const dateFilter: Prisma.DateTimeFilter = {};
    if (query.startDate !== undefined) {
      dateFilter.gte = parseTransactionDate(query.startDate);
    }
    if (query.endDate !== undefined) {
      dateFilter.lte = parseTransactionDate(query.endDate);
    }

    const where: Prisma.TransactionWhereInput = {
      userId,
      ...(query.type !== undefined ? { type: query.type } : {}),
      ...(query.categoryId !== undefined
        ? { categoryId: query.categoryId }
        : {}),
      ...(Object.keys(dateFilter).length > 0
        ? { transactionDate: dateFilter }
        : {}),
      ...(search
        ? {
            description: {
              contains: escapeLikePattern(search),
              mode: 'insensitive',
            },
          }
        : {}),
    };

    // Append deterministic tie-breakers so equal primary values never produce
    // unstable page boundaries.
    const orderBy: Prisma.TransactionOrderByWithRelationInput[] =
      sortBy === 'createdAt'
        ? [{ createdAt: sortOrder }, { id: sortOrder }]
        : [
            { transactionDate: sortOrder },
            { createdAt: sortOrder },
            { id: sortOrder },
          ];

    const skip = (page - 1) * limit;
    if (!Number.isSafeInteger(skip)) {
      // A page far beyond the last page still yields an empty result instead
      // of a value Prisma cannot fit into its 64-bit skip argument.
      const total = await this.prisma.transaction.count({ where });
      return {
        transactions: [],
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    }

    const [total, records] = await this.prisma.$transaction([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: TRANSACTION_SELECT,
      }),
    ]);

    return {
      transactions: records.map(serializeTransaction),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(userId: string, id: string): Promise<TransactionResult> {
    // Matching on both id and userId makes another user's transaction look
    // identical to a missing one (404) and never leaks its existence.
    const transaction = await this.prisma.transaction.findFirst({
      where: { id, userId },
      select: TRANSACTION_SELECT,
    });

    if (!transaction) {
      throw new NotFoundException(TRANSACTION_NOT_FOUND_MESSAGE);
    }

    return { transaction: serializeTransaction(transaction) };
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<TransactionResult> {
    let effectiveCategoryId: string | null = null;
    let effectiveType: TransactionType | null = null;

    try {
      const transaction = await this.prisma.$transaction(async (tx) => {
        // Ownership is part of the lookup; another user's transaction is
        // indistinguishable from a missing one (404).
        const existing = await tx.transaction.findFirst({
          where: { id, userId },
          select: {
            id: true,
            type: true,
            categoryId: true,
            category: { select: { type: true } },
          },
        });
        if (!existing) {
          throw new NotFoundException(TRANSACTION_NOT_FOUND_MESSAGE);
        }

        const nextType = dto.type ?? existing.type;
        effectiveType = nextType;

        if (dto.categoryId !== undefined) {
          effectiveCategoryId = dto.categoryId;
          if (dto.categoryId !== null) {
            const category = await tx.category.findFirst({
              where: { id: dto.categoryId, userId },
              select: { id: true, type: true },
            });
            if (!category) {
              // Missing and another user's categories are indistinguishable.
              throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
            }
            if (category.type !== nextType) {
              throw new BadRequestException(CATEGORY_TYPE_MISMATCH_MESSAGE);
            }
          }
        } else {
          effectiveCategoryId = existing.categoryId;
          // Changing type while keeping the existing category is only valid if
          // that category already matches the resulting type.
          if (
            existing.categoryId !== null &&
            existing.category?.type !== nextType
          ) {
            throw new BadRequestException(CATEGORY_TYPE_MISMATCH_MESSAGE);
          }
        }

        return tx.transaction.update({
          where: { id: existing.id, userId },
          data: {
            ...(dto.description !== undefined
              ? { description: dto.description.trim() }
              : {}),
            ...(dto.amount !== undefined
              ? { amount: dto.amount.toFixed(2) }
              : {}),
            ...(dto.type !== undefined ? { type: dto.type } : {}),
            ...(dto.transactionDate !== undefined
              ? { transactionDate: parseTransactionDate(dto.transactionDate) }
              : {}),
            ...(dto.categoryId !== undefined
              ? { categoryId: dto.categoryId }
              : {}),
          },
          select: TRANSACTION_SELECT,
        });
      });

      return { transaction: serializeTransaction(transaction) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') {
          throw new NotFoundException(TRANSACTION_NOT_FOUND_MESSAGE);
        }
        if (
          error.code === 'P2003' &&
          effectiveCategoryId !== null &&
          effectiveType !== null
        ) {
          // The category was deleted or changed between validation and the
          // update; the composite foreign key rejected the write.
          const category = await this.prisma.category.findFirst({
            where: { id: effectiveCategoryId, userId },
            select: { type: true },
          });
          if (!category) {
            throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
          }
          if (category.type !== effectiveType) {
            throw new BadRequestException(CATEGORY_TYPE_MISMATCH_MESSAGE);
          }
        }
      }
      throw error;
    }
  }

  async remove(userId: string, id: string): Promise<void> {
    // A single user-scoped DELETE is atomic. Another user's transaction deletes
    // zero rows and is indistinguishable from a missing one.
    const { count } = await this.prisma.transaction.deleteMany({
      where: { id, userId },
    });

    if (count === 0) {
      throw new NotFoundException(TRANSACTION_NOT_FOUND_MESSAGE);
    }
  }
}
