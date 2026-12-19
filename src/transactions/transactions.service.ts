import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { CATEGORY_NOT_FOUND_MESSAGE } from '../categories/categories.service.js';
import {
  BULK_DELETE_EMPTY_MESSAGE,
  BULK_DELETE_LIMIT_MESSAGE,
  BULK_DELETE_MAX_IDS,
} from '../common/dto/bulk-delete.dto.js';
import type { ApiFieldError } from '../common/validation/validation.config.js';
import { Prisma, type TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BulkCreateTransactionsDto } from './dto/bulk-create-transactions.dto.js';
import {
  CreateTransactionDto,
  validateCreateTransactionInput,
} from './dto/create-transaction.dto.js';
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
export const BULK_TRANSACTION_NOT_FOUND_MESSAGE =
  'One or more transactions were not found';

export const BULK_TRANSACTIONS_DEFAULT_MAX = 50;
export const BULK_VALIDATION_MAX_ERRORS = 100;
export const BULK_EMPTY_CODE = 'BULK_EMPTY';
export const BULK_LIMIT_EXCEEDED_CODE = 'BULK_LIMIT_EXCEEDED';
export const BULK_VALIDATION_FAILED_CODE = 'BULK_VALIDATION_FAILED';
export const BULK_EMPTY_MESSAGE = 'Add at least one transaction.';
export const BULK_VALIDATION_FAILED_MESSAGE = 'Some transactions are invalid';

export type BulkCreateOutcome =
  | 'success'
  | 'validation_failed'
  | 'empty'
  | 'limit_exceeded'
  | 'error';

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

export interface BulkCreateTransactionsResult {
  count: number;
  transactions: TransactionDto[];
}

export interface BulkDeleteResult {
  deletedCount: number;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTransactionType(value: unknown): value is TransactionType {
  return value === 'INCOME' || value === 'EXPENSE';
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
  private readonly logger = new Logger(TransactionsService.name);

  constructor(
    protected readonly prisma: PrismaService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  /**
   * Creates 1..BULK_TRANSACTIONS_MAX transactions atomically.
   *
   * Rows are validated with the shared single-create rules first, then all
   * distinct categories are loaded in one user-scoped query. Only when every
   * row is valid does a single database transaction insert them in submitted
   * order, so a bad row never produces a partial write.
   */
  async createBulk(
    userId: string,
    dto: BulkCreateTransactionsDto,
  ): Promise<BulkCreateTransactionsResult> {
    const startedAt = Date.now();
    const rows = dto.transactions;
    const max = this.getBulkTransactionsMax();

    if (rows.length === 0) {
      this.logBulkOutcome(userId, 0, 'empty', startedAt);
      throw new BadRequestException({
        message: BULK_EMPTY_MESSAGE,
        code: BULK_EMPTY_CODE,
      });
    }

    if (rows.length > max) {
      this.logBulkOutcome(userId, rows.length, 'limit_exceeded', startedAt);
      throw new BadRequestException({
        message: `You can add up to ${max} transactions at a time.`,
        code: BULK_LIMIT_EXCEEDED_CODE,
      });
    }

    const validatedRows: Array<CreateTransactionDto | null> = [];
    const errors: ApiFieldError[] = [];

    for (const [index, row] of rows.entries()) {
      if (!isRecord(row)) {
        errors.push({
          index,
          field: 'transaction',
          message: 'Transaction must be an object',
        });
        validatedRows.push(null);
        continue;
      }

      const { dto: rowDto, errors: rowErrors } =
        await validateCreateTransactionInput(row);
      validatedRows.push(rowDto);

      for (const error of rowErrors) {
        errors.push({ index, field: error.field, message: error.message });
      }
    }

    // One user-scoped query for every distinct category in the request. This
    // also reports category errors for rows whose other fields were invalid.
    errors.push(...(await this.findCategoryErrors(userId, validatedRows)));

    if (errors.length > 0) {
      this.logBulkOutcome(userId, rows.length, 'validation_failed', startedAt);
      throw new BadRequestException({
        message: BULK_VALIDATION_FAILED_MESSAGE,
        code: BULK_VALIDATION_FAILED_CODE,
        errors: errors.slice(0, BULK_VALIDATION_MAX_ERRORS),
      });
    }

    const rowsToCreate = validatedRows.filter(
      (row): row is CreateTransactionDto => row !== null,
    );

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const records: TransactionRecord[] = [];

        // A transactional loop keeps the write atomic while returning the
        // created records. Prisma applies @default(now()) once per statement;
        // list queries already use an id tie-breaker, so ordering stays
        // deterministic even when rows share a createdAt value.
        for (const row of rowsToCreate) {
          const record = await tx.transaction.create({
            data: {
              description: row.description.trim(),
              amount: row.amount.toFixed(2),
              type: row.type,
              transactionDate: parseTransactionDate(row.transactionDate),
              userId,
              categoryId: row.categoryId ?? null,
            },
            select: TRANSACTION_SELECT,
          });
          records.push(record);
        }

        return records;
      });

      this.logBulkOutcome(userId, rows.length, 'success', startedAt);

      return {
        count: created.length,
        transactions: created.map(serializeTransaction),
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        // A category was deleted or changed between the check and the write.
        // The transaction has rolled back; re-check categories to report
        // accurate row indices, or rethrow when the failure was unrelated.
        const categoryErrors = await this.findCategoryErrors(
          userId,
          rowsToCreate,
        ).catch(() => []);

        if (categoryErrors.length > 0) {
          this.logBulkOutcome(
            userId,
            rows.length,
            'validation_failed',
            startedAt,
          );
          throw new BadRequestException({
            message: BULK_VALIDATION_FAILED_MESSAGE,
            code: BULK_VALIDATION_FAILED_CODE,
            errors: categoryErrors.slice(0, BULK_VALIDATION_MAX_ERRORS),
          });
        }
      }

      this.logBulkOutcome(userId, rows.length, 'error', startedAt);
      throw error;
    }
  }

  private getBulkTransactionsMax(): number {
    const configured = this.configService?.get<string>('BULK_TRANSACTIONS_MAX');
    if (!configured) {
      return BULK_TRANSACTIONS_DEFAULT_MAX;
    }

    const parsed = Number.parseInt(configured, 10);
    return Number.isSafeInteger(parsed) && parsed > 0
      ? parsed
      : BULK_TRANSACTIONS_DEFAULT_MAX;
  }

  private async findCategoryErrors(
    userId: string,
    rows: Array<CreateTransactionDto | null>,
  ): Promise<ApiFieldError[]> {
    const categoryIds = new Set<string>();

    for (const row of rows) {
      if (
        row &&
        typeof row.categoryId === 'string' &&
        isUUID(row.categoryId) &&
        isTransactionType(row.type)
      ) {
        categoryIds.add(row.categoryId);
      }
    }

    if (categoryIds.size === 0) {
      return [];
    }

    const categories = await this.prisma.category.findMany({
      where: { id: { in: [...categoryIds] }, userId },
      select: { id: true, type: true },
    });
    const categoryById = new Map(
      categories.map((category) => [category.id, category]),
    );
    const errors: ApiFieldError[] = [];

    rows.forEach((row, index) => {
      if (
        !row ||
        typeof row.categoryId !== 'string' ||
        !isUUID(row.categoryId) ||
        !isTransactionType(row.type)
      ) {
        return;
      }

      const category = categoryById.get(row.categoryId);
      if (!category) {
        // Missing and another user's categories are indistinguishable.
        errors.push({
          index,
          field: 'categoryId',
          message: CATEGORY_NOT_FOUND_MESSAGE,
        });
      } else if (category.type !== row.type) {
        errors.push({
          index,
          field: 'categoryId',
          message: CATEGORY_TYPE_MISMATCH_MESSAGE,
        });
      }
    });

    return errors;
  }

  private logBulkOutcome(
    userId: string,
    rowCount: number,
    outcome: BulkCreateOutcome,
    startedAt: number,
  ): void {
    // Only identifiers, counts and timing: never descriptions or amounts.
    this.logger.log(
      `Bulk transaction creation userId=${userId} rows=${rowCount} outcome=${outcome} durationMs=${Date.now() - startedAt}`,
    );
  }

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

  /**
   * Deletes several transactions in one atomic database transaction.
   *
   * If any ID is missing or belongs to another user, the count does not match
   * and the thrown 404 rolls the whole transaction back, so nothing is deleted.
   */
  async removeBulk(userId: string, ids: string[]): Promise<BulkDeleteResult> {
    const uniqueIds = [...new Set(ids)];

    if (uniqueIds.length === 0) {
      throw new BadRequestException(BULK_DELETE_EMPTY_MESSAGE);
    }
    if (uniqueIds.length > BULK_DELETE_MAX_IDS) {
      throw new BadRequestException(BULK_DELETE_LIMIT_MESSAGE);
    }

    const deletedCount = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.transaction.deleteMany({
        where: { id: { in: uniqueIds }, userId },
      });

      if (count !== uniqueIds.length) {
        throw new NotFoundException(BULK_TRANSACTION_NOT_FOUND_MESSAGE);
      }

      return count;
    });

    return { deletedCount };
  }
}
