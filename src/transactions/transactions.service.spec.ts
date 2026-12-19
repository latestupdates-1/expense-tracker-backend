import {
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { CATEGORY_NOT_FOUND_MESSAGE } from '../categories/categories.service.js';
import { Prisma, TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BulkCreateTransactionsDto } from './dto/bulk-create-transactions.dto.js';
import { CreateTransactionDto } from './dto/create-transaction.dto.js';
import type { FindTransactionsQueryDto } from './dto/find-transactions-query.dto.js';
import {
  BULK_EMPTY_CODE,
  BULK_EMPTY_MESSAGE,
  BULK_LIMIT_EXCEEDED_CODE,
  BULK_VALIDATION_FAILED_CODE,
  BULK_VALIDATION_FAILED_MESSAGE,
  BULK_TRANSACTION_NOT_FOUND_MESSAGE,
  BULK_VALIDATION_MAX_ERRORS,
  CATEGORY_TYPE_MISMATCH_MESSAGE,
  TRANSACTION_NOT_FOUND_MESSAGE,
  TransactionsService,
} from './transactions.service.js';

describe('TransactionsService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const categoryId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
  const transactionId = '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d';
  const createdAt = new Date('2026-12-17T12:00:00.000Z');
  const updatedAt = new Date('2026-12-17T12:30:00.000Z');
  const expenseCategory = {
    id: categoryId,
    name: 'Food',
    type: TransactionType.EXPENSE,
  };
  const incomeCategory = {
    id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5e',
    name: 'Salary',
    type: TransactionType.INCOME,
  };

  const input = {
    description: '  Lunch with the team  ',
    amount: 25.5,
    type: TransactionType.EXPENSE,
    transactionDate: '2026-12-17',
    categoryId,
  } satisfies CreateTransactionDto;

  const storedRecord = {
    id: transactionId,
    description: 'Lunch with the team',
    amount: new Prisma.Decimal('25.50'),
    type: TransactionType.EXPENSE,
    transactionDate: new Date('2026-12-17T00:00:00.000Z'),
    categoryId,
    category: expenseCategory,
    createdAt,
    updatedAt,
  };

  const incomeRecord = {
    ...storedRecord,
    id: '9c3e5d7f-2a4b-4c6d-8e9f-3b5d7f9a1c2e',
    description: 'Monthly salary',
    amount: new Prisma.Decimal('2500'),
    type: TransactionType.INCOME,
    transactionDate: new Date('2026-12-01T00:00:00.000Z'),
    categoryId: incomeCategory.id,
    category: incomeCategory,
    createdAt: new Date('2026-12-17T13:00:00.000Z'),
    updatedAt: new Date('2026-12-17T13:00:00.000Z'),
  };

  const serializedTransaction = {
    id: transactionId,
    description: 'Lunch with the team',
    amount: '25.50',
    type: TransactionType.EXPENSE,
    transactionDate: '2026-12-17',
    categoryId,
    category: expenseCategory,
    createdAt,
    updatedAt,
  };

  const transactionSelect = {
    id: true,
    description: true,
    amount: true,
    type: true,
    transactionDate: true,
    categoryId: true,
    category: { select: { id: true, name: true, type: true } },
    createdAt: true,
    updatedAt: true,
  };

  const existingLookup = {
    id: transactionId,
    type: TransactionType.EXPENSE,
    categoryId,
    category: { type: TransactionType.EXPENSE },
  };

  interface PrismaMock {
    category: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    transaction: {
      create: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  }

  let prisma: PrismaMock;
  let service: TransactionsService;

  beforeEach(() => {
    prisma = {
      category: { findFirst: vi.fn(), findMany: vi.fn() },
      transaction: {
        create: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn(),
      },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(
      (arg: Promise<unknown>[] | ((tx: PrismaMock) => unknown)) =>
        typeof arg === 'function' ? arg(prisma) : Promise.all(arg),
    );
    service = new TransactionsService(prisma as unknown as PrismaService);
  });

  it('creates an expense transaction with a matching category and serializes Decimal and Date fields', async () => {
    prisma.category.findFirst.mockResolvedValue(expenseCategory);
    prisma.transaction.create.mockResolvedValue(storedRecord);

    const result = await service.create(userId, input);

    expect(prisma.category.findFirst).toHaveBeenCalledWith({
      where: { id: categoryId, userId },
      select: { id: true, name: true, type: true },
    });
    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: {
        description: 'Lunch with the team',
        amount: '25.50',
        type: TransactionType.EXPENSE,
        transactionDate: new Date('2026-12-17T00:00:00.000Z'),
        userId,
        categoryId,
      },
      select: {
        id: true,
        description: true,
        amount: true,
        type: true,
        transactionDate: true,
        categoryId: true,
        category: { select: { id: true, name: true, type: true } },
        createdAt: true,
        updatedAt: true,
      },
    });
    expect(result).toEqual({
      transaction: {
        id: transactionId,
        description: 'Lunch with the team',
        amount: '25.50',
        type: TransactionType.EXPENSE,
        transactionDate: '2026-12-17',
        categoryId,
        category: expenseCategory,
        createdAt,
        updatedAt,
      },
    });
    expect(result.transaction).not.toHaveProperty('userId');
  });

  it('creates an income transaction using the authenticated user id', async () => {
    prisma.category.findFirst.mockResolvedValue(incomeCategory);
    prisma.transaction.create.mockResolvedValue({
      ...storedRecord,
      description: 'Monthly salary',
      amount: new Prisma.Decimal('2500'),
      type: TransactionType.INCOME,
      transactionDate: new Date('2026-12-01T00:00:00.000Z'),
      categoryId: incomeCategory.id,
      category: incomeCategory,
    });

    const result = await service.create(userId, {
      description: 'Monthly salary',
      amount: 2500,
      type: TransactionType.INCOME,
      transactionDate: '2026-12-01',
      categoryId: incomeCategory.id,
    } as CreateTransactionDto);

    expect(prisma.category.findFirst).toHaveBeenCalledWith({
      where: { id: incomeCategory.id, userId },
      select: { id: true, name: true, type: true },
    });
    expect(prisma.transaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: '2500.00',
          type: TransactionType.INCOME,
          transactionDate: new Date('2026-12-01T00:00:00.000Z'),
          userId,
          categoryId: incomeCategory.id,
        }) as unknown,
      }),
    );
    expect(result.transaction).toMatchObject({
      amount: '2500.00',
      type: TransactionType.INCOME,
      transactionDate: '2026-12-01',
      category: incomeCategory,
    });
  });

  it('creates an uncategorized transaction when categoryId is omitted', async () => {
    const { categoryId: _categoryId, ...withoutCategory } = input;
    prisma.transaction.create.mockResolvedValue({
      ...storedRecord,
      categoryId: null,
      category: null,
    });

    const result = await service.create(
      userId,
      withoutCategory as CreateTransactionDto,
    );

    expect(prisma.category.findFirst).not.toHaveBeenCalled();
    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: {
        description: 'Lunch with the team',
        amount: '25.50',
        type: TransactionType.EXPENSE,
        transactionDate: new Date('2026-12-17T00:00:00.000Z'),
        userId,
        categoryId: null,
      },
      select: expect.any(Object) as unknown,
    });
    expect(result.transaction).toMatchObject({
      categoryId: null,
      category: null,
    });
  });

  it('creates an uncategorized transaction when categoryId is explicitly null', async () => {
    prisma.transaction.create.mockResolvedValue({
      ...storedRecord,
      categoryId: null,
      category: null,
    });

    await service.create(userId, {
      ...input,
      categoryId: null,
    } as CreateTransactionDto);

    expect(prisma.category.findFirst).not.toHaveBeenCalled();
    expect(prisma.transaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ categoryId: null }) as unknown,
      }),
    );
  });

  it('stores and serializes boundary amounts without precision loss', async () => {
    prisma.transaction.create.mockResolvedValue({
      ...storedRecord,
      amount: new Prisma.Decimal('9999999999.99'),
      categoryId: null,
      category: null,
    });

    const result = await service.create(userId, {
      ...input,
      amount: 9999999999.99,
      categoryId: null,
    } as CreateTransactionDto);

    expect(prisma.transaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: '9999999999.99',
        }) as unknown,
      }),
    );
    expect(result.transaction.amount).toBe('9999999999.99');
    expect(typeof result.transaction.amount).toBe('string');
  });

  it('rejects a missing or another user category with 404 before creating', async () => {
    prisma.category.findFirst.mockResolvedValue(null);

    const error = await service
      .create(userId, input)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundException);
    expect(error).toMatchObject({
      message: CATEGORY_NOT_FOUND_MESSAGE,
      status: 404,
    });
    expect(prisma.transaction.create).not.toHaveBeenCalled();
  });

  it('rejects a category whose type does not match the transaction type', async () => {
    prisma.category.findFirst.mockResolvedValue(incomeCategory);

    const error = await service
      .create(userId, input)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error).toMatchObject({
      message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      status: 400,
    });
    expect(prisma.transaction.create).not.toHaveBeenCalled();
  });

  it('maps a concurrent category deletion foreign-key failure to 404', async () => {
    prisma.category.findFirst
      .mockResolvedValueOnce(expenseCategory)
      .mockResolvedValueOnce(null);
    prisma.transaction.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError(
        'Foreign key constraint violated on the constraint: `transactions_categoryId_userId_type_fkey`',
        { code: 'P2003', clientVersion: '7.10.1' },
      ),
    );

    await expect(service.create(userId, input)).rejects.toMatchObject({
      message: CATEGORY_NOT_FOUND_MESSAGE,
      status: 404,
    });
    expect(prisma.category.findFirst).toHaveBeenCalledTimes(2);
  });

  it('maps a concurrent category type change foreign-key failure to 400', async () => {
    prisma.category.findFirst
      .mockResolvedValueOnce(expenseCategory)
      .mockResolvedValueOnce({ type: TransactionType.INCOME });
    prisma.transaction.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError(
        'Foreign key constraint violated on the constraint: `transactions_categoryId_userId_type_fkey`',
        { code: 'P2003', clientVersion: '7.10.1' },
      ),
    );

    await expect(service.create(userId, input)).rejects.toMatchObject({
      message: CATEGORY_TYPE_MISMATCH_MESSAGE,
      status: 400,
    });
  });

  it('does not swallow unexpected database errors', async () => {
    const lookupError = new Error('connect ECONNREFUSED');
    prisma.category.findFirst.mockRejectedValue(lookupError);
    await expect(service.create(userId, input)).rejects.toBe(lookupError);

    const createError = new Error('insert failed');
    prisma.category.findFirst.mockReset().mockResolvedValue(expenseCategory);
    prisma.transaction.create.mockRejectedValue(createError);
    await expect(service.create(userId, input)).rejects.toBe(createError);
  });

  describe('findAll', () => {
    const mockList = (records: unknown[], total: number) => {
      prisma.transaction.findMany.mockResolvedValue(records);
      prisma.transaction.count.mockResolvedValue(total);
    };

    it('applies default pagination, sorting and user scoping', async () => {
      mockList([storedRecord], 1);

      const result = await service.findAll(userId, {});

      const expectedWhere = { userId };
      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: expectedWhere,
      });
      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        orderBy: [
          { transactionDate: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        skip: 0,
        take: 20,
        select: transactionSelect,
      });
      expect(result).toEqual({
        transactions: [serializedTransaction],
        total: 1,
        page: 1,
        limit: 20,
        totalPages: 1,
      });
    });

    it('combines type, category, date range and trimmed description filters', async () => {
      mockList([storedRecord], 1);

      await service.findAll(userId, {
        type: TransactionType.EXPENSE,
        categoryId,
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        search: '  lunch  ',
      } as FindTransactionsQueryDto);

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId,
            type: TransactionType.EXPENSE,
            categoryId,
            transactionDate: {
              gte: new Date('2026-12-01T00:00:00.000Z'),
              lte: new Date('2026-12-31T00:00:00.000Z'),
            },
            description: { contains: 'lunch', mode: 'insensitive' },
          },
        }),
      );
      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: {
          userId,
          type: TransactionType.EXPENSE,
          categoryId,
          transactionDate: {
            gte: new Date('2026-12-01T00:00:00.000Z'),
            lte: new Date('2026-12-31T00:00:00.000Z'),
          },
          description: { contains: 'lunch', mode: 'insensitive' },
        },
      });
    });

    it('supports open-ended and equal-bound date ranges', async () => {
      mockList([], 0);

      await service.findAll(userId, { startDate: '2026-12-01' });
      expect(prisma.transaction.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            userId,
            transactionDate: { gte: new Date('2026-12-01T00:00:00.000Z') },
          },
        }),
      );

      await service.findAll(userId, { endDate: '2026-12-31' });
      expect(prisma.transaction.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            userId,
            transactionDate: { lte: new Date('2026-12-31T00:00:00.000Z') },
          },
        }),
      );

      await service.findAll(userId, {
        startDate: '2026-12-17',
        endDate: '2026-12-17',
      });
      expect(prisma.transaction.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            userId,
            transactionDate: {
              gte: new Date('2026-12-17T00:00:00.000Z'),
              lte: new Date('2026-12-17T00:00:00.000Z'),
            },
          },
        }),
      );
    });

    it('ignores blank searches', async () => {
      mockList([], 0);

      await service.findAll(userId, { search: '   ' });

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId } }),
      );
    });

    it('escapes LIKE wildcards in search so they match literally', async () => {
      mockList([], 0);

      await service.findAll(userId, { search: ' 50%_off\\sale ' });

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId,
            description: {
              contains: '50\\%\\_off\\\\sale',
              mode: 'insensitive',
            },
          },
        }),
      );
    });

    it('orders by createdAt with an id tie-breaker when sortBy is createdAt', async () => {
      mockList([], 0);

      await service.findAll(userId, {
        sortBy: 'createdAt',
        sortOrder: 'asc',
      } as FindTransactionsQueryDto);

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      );
    });

    it('orders by transactionDate asc with deterministic tie-breakers', async () => {
      mockList([], 0);

      await service.findAll(userId, {
        sortBy: 'transactionDate',
        sortOrder: 'asc',
      } as FindTransactionsQueryDto);

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [
            { transactionDate: 'asc' },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
        }),
      );
    });

    it('computes pagination offsets and total pages including partial last pages', async () => {
      mockList([storedRecord], 5);

      const result = await service.findAll(userId, {
        page: 3,
        limit: 2,
      } as FindTransactionsQueryDto);

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 4, take: 2 }),
      );
      expect(result).toMatchObject({
        transactions: [serializedTransaction],
        total: 5,
        page: 3,
        limit: 2,
        totalPages: 3,
      });
    });

    it('returns an empty page instead of overflowing for an extremely large page number', async () => {
      prisma.transaction.count.mockResolvedValue(5);
      const page = 1e16;

      const result = await service.findAll(userId, {
        page,
        limit: 20,
      } as FindTransactionsQueryDto);

      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: { userId },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.transaction.findMany).not.toHaveBeenCalled();
      expect(result).toEqual({
        transactions: [],
        total: 5,
        page,
        limit: 20,
        totalPages: 1,
      });
    });

    it('returns an empty page with zero total pages when nothing matches', async () => {
      mockList([], 0);

      const result = await service.findAll(userId, {
        page: 2,
        limit: 10,
      } as FindTransactionsQueryDto);

      expect(result).toEqual({
        transactions: [],
        total: 0,
        page: 2,
        limit: 10,
        totalPages: 0,
      });
    });

    it('preserves the order returned by the database and serializes every amount as a string', async () => {
      mockList([incomeRecord, storedRecord], 2);

      const result = await service.findAll(userId, {});

      expect(result.transactions.map((transaction) => transaction.id)).toEqual([
        incomeRecord.id,
        storedRecord.id,
      ]);
      expect(
        result.transactions.map((transaction) => transaction.amount),
      ).toEqual(['2500.00', '25.50']);
      expect(result.transactions[1]).toEqual(serializedTransaction);
    });

    it('propagates database errors', async () => {
      const error = new Error('query failed');
      prisma.$transaction.mockRejectedValue(error);

      await expect(service.findAll(userId, {})).rejects.toBe(error);
    });
  });

  describe('findOne', () => {
    it('retrieves a transaction scoped to the authenticated user', async () => {
      prisma.transaction.findFirst.mockResolvedValue(storedRecord);

      const result = await service.findOne(userId, transactionId);

      expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: transactionId, userId },
        select: expect.objectContaining({
          id: true,
          description: true,
          amount: true,
          categoryId: true,
          category: { select: { id: true, name: true, type: true } },
        }) as unknown,
      });
      expect(result).toEqual({ transaction: serializedTransaction });
    });

    it('returns 404 for a missing or another user transaction without leaking details', async () => {
      prisma.transaction.findFirst.mockResolvedValue(null);

      const error = await service
        .findOne(userId, transactionId)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: TRANSACTION_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('connection lost');
      prisma.transaction.findFirst.mockRejectedValue(error);

      await expect(service.findOne(userId, transactionId)).rejects.toBe(error);
    });
  });

  describe('update', () => {
    const newUpdatedAt = new Date('2026-12-17T14:00:00.000Z');

    it('updates only supplied fields for the authenticated user and preserves the rest', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.transaction.update.mockResolvedValue({
        ...storedRecord,
        description: 'Updated description',
        updatedAt: newUpdatedAt,
      });

      const result = await service.update(userId, transactionId, {
        description: '  Updated description  ',
      });

      expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: transactionId, userId },
        select: {
          id: true,
          type: true,
          categoryId: true,
          category: { select: { type: true } },
        },
      });
      expect(prisma.category.findFirst).not.toHaveBeenCalled();
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: transactionId, userId },
        data: { description: 'Updated description' },
        select: transactionSelect,
      });
      expect(result).toEqual({
        transaction: {
          ...serializedTransaction,
          description: 'Updated description',
          updatedAt: newUpdatedAt,
        },
      });
    });

    it('updates all fields with a compatible category and serializes amount and date', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.category.findFirst.mockResolvedValue(incomeCategory);
      const updatedRecord = {
        ...storedRecord,
        description: 'Updated salary',
        amount: new Prisma.Decimal('150.5'),
        type: TransactionType.INCOME,
        transactionDate: new Date('2026-12-18T00:00:00.000Z'),
        categoryId: incomeCategory.id,
        category: incomeCategory,
        updatedAt: newUpdatedAt,
      };
      prisma.transaction.update.mockResolvedValue(updatedRecord);

      const result = await service.update(userId, transactionId, {
        description: 'Updated salary',
        amount: 150.5,
        type: TransactionType.INCOME,
        transactionDate: '2026-12-18',
        categoryId: incomeCategory.id,
      });

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: { id: incomeCategory.id, userId },
        select: { id: true, type: true },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: transactionId, userId },
        data: {
          description: 'Updated salary',
          amount: '150.50',
          type: TransactionType.INCOME,
          transactionDate: new Date('2026-12-18T00:00:00.000Z'),
          categoryId: incomeCategory.id,
        },
        select: transactionSelect,
      });
      expect(result).toEqual({
        transaction: {
          ...serializedTransaction,
          description: 'Updated salary',
          amount: '150.50',
          type: TransactionType.INCOME,
          transactionDate: '2026-12-18',
          categoryId: incomeCategory.id,
          category: incomeCategory,
          updatedAt: newUpdatedAt,
        },
      });
    });

    it('allows changing type for an uncategorized transaction without categoryId', async () => {
      prisma.transaction.findFirst.mockResolvedValue({
        id: transactionId,
        type: TransactionType.EXPENSE,
        categoryId: null,
        category: null,
      });
      prisma.transaction.update.mockResolvedValue({
        ...storedRecord,
        type: TransactionType.INCOME,
        categoryId: null,
        category: null,
        updatedAt: newUpdatedAt,
      });

      const result = await service.update(userId, transactionId, {
        type: TransactionType.INCOME,
      });

      expect(prisma.category.findFirst).not.toHaveBeenCalled();
      expect(prisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { type: TransactionType.INCOME },
        }),
      );
      expect(result.transaction).toMatchObject({
        type: TransactionType.INCOME,
        categoryId: null,
        category: null,
      });
    });

    it('allows changing type and explicitly removing the category with null', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.transaction.update.mockResolvedValue({
        ...storedRecord,
        type: TransactionType.INCOME,
        categoryId: null,
        category: null,
        updatedAt: newUpdatedAt,
      });

      const result = await service.update(userId, transactionId, {
        type: TransactionType.INCOME,
        categoryId: null,
      });

      expect(prisma.category.findFirst).not.toHaveBeenCalled();
      expect(prisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { type: TransactionType.INCOME, categoryId: null },
        }),
      );
      expect(result.transaction).toMatchObject({
        type: TransactionType.INCOME,
        categoryId: null,
        category: null,
      });
    });

    it('rejects a type change that leaves the existing category incompatible when categoryId is omitted', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);

      const error = await service
        .update(userId, transactionId, { type: TransactionType.INCOME })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(error).toMatchObject({
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
        status: 400,
      });
      expect(prisma.category.findFirst).not.toHaveBeenCalled();
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it('rejects a supplied category whose type does not match the resulting transaction type', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.category.findFirst.mockResolvedValue(incomeCategory);

      await expect(
        service.update(userId, transactionId, {
          categoryId: incomeCategory.id,
        }),
      ).rejects.toMatchObject({
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
        status: 400,
      });
      expect(prisma.transaction.update).not.toHaveBeenCalled();

      prisma.category.findFirst.mockResolvedValue(expenseCategory);
      await expect(
        service.update(userId, transactionId, {
          type: TransactionType.INCOME,
          categoryId: expenseCategory.id,
        }),
      ).rejects.toMatchObject({
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
        status: 400,
      });
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it('rejects a missing or another user category with 404', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.category.findFirst.mockResolvedValue(null);

      const error = await service
        .update(userId, transactionId, { categoryId })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: CATEGORY_NOT_FOUND_MESSAGE,
        status: 404,
      });
      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: { id: categoryId, userId },
        select: { id: true, type: true },
      });
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it('returns 404 for a missing or another user transaction before validating fields', async () => {
      prisma.transaction.findFirst.mockResolvedValue(null);

      const error = await service
        .update(userId, transactionId, { description: 'Updated' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: TRANSACTION_NOT_FOUND_MESSAGE,
        status: 404,
      });
      expect(prisma.category.findFirst).not.toHaveBeenCalled();
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it('maps a concurrent category deletion foreign-key failure to 404', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.category.findFirst
        .mockResolvedValueOnce(expenseCategory)
        .mockResolvedValueOnce(null);
      prisma.transaction.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Foreign key constraint violated on the constraint: `transactions_categoryId_userId_type_fkey`',
          { code: 'P2003', clientVersion: '7.10.1' },
        ),
      );

      await expect(
        service.update(userId, transactionId, { categoryId }),
      ).rejects.toMatchObject({
        message: CATEGORY_NOT_FOUND_MESSAGE,
        status: 404,
      });
      expect(prisma.category.findFirst).toHaveBeenCalledTimes(2);
    });

    it('maps a concurrent category type change foreign-key failure to 400', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.category.findFirst
        .mockResolvedValueOnce(expenseCategory)
        .mockResolvedValueOnce({ type: TransactionType.INCOME });
      prisma.transaction.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Foreign key constraint violated on the constraint: `transactions_categoryId_userId_type_fkey`',
          { code: 'P2003', clientVersion: '7.10.1' },
        ),
      );

      await expect(
        service.update(userId, transactionId, { categoryId }),
      ).rejects.toMatchObject({
        message: CATEGORY_TYPE_MISMATCH_MESSAGE,
        status: 400,
      });
    });

    it('rethrows a foreign-key failure when the category still matches', async () => {
      const fkError = new Prisma.PrismaClientKnownRequestError(
        'Foreign key constraint violated',
        { code: 'P2003', clientVersion: '7.10.1' },
      );
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.category.findFirst
        .mockResolvedValueOnce(expenseCategory)
        .mockResolvedValueOnce({ type: TransactionType.EXPENSE });
      prisma.transaction.update.mockRejectedValue(fkError);

      await expect(
        service.update(userId, transactionId, { categoryId }),
      ).rejects.toBe(fkError);
    });

    it('maps a concurrent transaction deletion to 404', async () => {
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.transaction.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: '7.10.1',
        }),
      );

      await expect(
        service.update(userId, transactionId, { description: 'Updated' }),
      ).rejects.toMatchObject({
        message: TRANSACTION_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });

    it('propagates unexpected database errors', async () => {
      const lookupError = new Error('connect ECONNREFUSED');
      prisma.transaction.findFirst.mockRejectedValue(lookupError);
      await expect(
        service.update(userId, transactionId, { description: 'Updated' }),
      ).rejects.toBe(lookupError);

      const updateError = new Error('update failed');
      prisma.transaction.findFirst.mockResolvedValue(existingLookup);
      prisma.transaction.update.mockRejectedValue(updateError);
      await expect(
        service.update(userId, transactionId, { description: 'Updated' }),
      ).rejects.toBe(updateError);
    });
  });

  describe('remove', () => {
    it('deletes only the authenticated user transaction', async () => {
      prisma.transaction.deleteMany.mockResolvedValue({ count: 1 });

      await expect(
        service.remove(userId, transactionId),
      ).resolves.toBeUndefined();

      expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: transactionId, userId },
      });
    });

    it('returns 404 for a missing or another user transaction', async () => {
      prisma.transaction.deleteMany.mockResolvedValue({ count: 0 });

      const error = await service
        .remove(userId, transactionId)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: TRANSACTION_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('delete failed');
      prisma.transaction.deleteMany.mockRejectedValue(error);

      await expect(service.remove(userId, transactionId)).rejects.toBe(error);
    });
  });

  describe('removeBulk', () => {
    const secondId = incomeRecord.id;

    it('deletes all selected transactions for the user in one transaction', async () => {
      prisma.transaction.deleteMany.mockResolvedValue({ count: 2 });

      const result = await service.removeBulk(userId, [
        transactionId,
        secondId,
      ]);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [transactionId, secondId] }, userId },
      });
      expect(result).toEqual({ deletedCount: 2 });
    });

    it('counts duplicate IDs once', async () => {
      prisma.transaction.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.removeBulk(userId, [
        transactionId,
        transactionId,
      ]);

      expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [transactionId] }, userId },
      });
      expect(result).toEqual({ deletedCount: 1 });
    });

    it('returns 404 and deletes nothing when any transaction is missing or owned by another user', async () => {
      prisma.transaction.deleteMany.mockResolvedValue({ count: 1 });

      const error = await service
        .removeBulk(userId, [transactionId, secondId])
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: BULK_TRANSACTION_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });

    it('rejects an empty list without touching the database', async () => {
      const error = await service
        .removeBulk(userId, [])
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects more than 100 IDs without touching the database', async () => {
      const ids = Array.from(
        { length: 101 },
        (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      );

      const error = await service
        .removeBulk(userId, ids)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('delete failed');
      prisma.$transaction.mockRejectedValue(error);

      await expect(
        service.removeBulk(userId, [transactionId, secondId]),
      ).rejects.toBe(error);
    });
  });

  describe('createBulk', () => {
    const missingCategoryId = '11111111-1111-4111-8111-111111111111';
    const otherUsersCategoryId = '22222222-2222-4222-8222-222222222222';
    const expenseRow = {
      description: 'Bulk lunch',
      amount: 12.5,
      type: TransactionType.EXPENSE,
      transactionDate: '2026-12-17',
      categoryId,
    };
    const incomeRow = {
      description: 'Monthly salary',
      amount: 2500,
      type: TransactionType.INCOME,
      transactionDate: '2026-12-01',
      categoryId: incomeCategory.id,
    };

    const bulkDto = (transactions: unknown[]) =>
      ({ transactions }) as BulkCreateTransactionsDto;

    const getBulkErrorBody = (error: unknown) =>
      (error as { getResponse(): Record<string, unknown> }).getResponse();

    it('validates all rows, loads categories once and inserts atomically in submitted order', async () => {
      const storedExpense = {
        ...storedRecord,
        description: 'Bulk lunch',
        amount: new Prisma.Decimal('12.50'),
      };
      prisma.category.findMany.mockResolvedValue([
        { id: categoryId, type: TransactionType.EXPENSE },
        { id: incomeCategory.id, type: TransactionType.INCOME },
      ]);
      prisma.transaction.create
        .mockResolvedValueOnce(storedExpense)
        .mockResolvedValueOnce(incomeRecord);

      const result = await service.createBulk(
        userId,
        bulkDto([expenseRow, incomeRow]),
      );

      expect(prisma.category.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: [categoryId, incomeCategory.id] },
          userId,
        },
        select: { id: true, type: true },
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.transaction.create).toHaveBeenCalledTimes(2);
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(1, {
        data: {
          description: 'Bulk lunch',
          amount: '12.50',
          type: TransactionType.EXPENSE,
          transactionDate: new Date('2026-12-17T00:00:00.000Z'),
          userId,
          categoryId,
        },
        select: transactionSelect,
      });
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(2, {
        data: {
          description: 'Monthly salary',
          amount: '2500.00',
          type: TransactionType.INCOME,
          transactionDate: new Date('2026-12-01T00:00:00.000Z'),
          userId,
          categoryId: incomeCategory.id,
        },
        select: transactionSelect,
      });
      expect(result).toEqual({
        count: 2,
        transactions: [
          {
            ...serializedTransaction,
            description: 'Bulk lunch',
            amount: '12.50',
          },
          {
            id: incomeRecord.id,
            description: 'Monthly salary',
            amount: '2500.00',
            type: TransactionType.INCOME,
            transactionDate: '2026-12-01',
            categoryId: incomeCategory.id,
            category: incomeCategory,
            createdAt: incomeRecord.createdAt,
            updatedAt: incomeRecord.updatedAt,
          },
        ],
      });
    });

    it('queries each distinct category only once', async () => {
      prisma.category.findMany.mockResolvedValue([
        { id: categoryId, type: TransactionType.EXPENSE },
      ]);
      prisma.transaction.create
        .mockResolvedValueOnce(storedRecord)
        .mockResolvedValueOnce(storedRecord);

      await service.createBulk(
        userId,
        bulkDto([
          { ...expenseRow, description: 'First' },
          { ...expenseRow, description: 'Second' },
        ]),
      );

      expect(prisma.category.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: { id: { in: [categoryId] }, userId },
        select: { id: true, type: true },
      });
    });

    it('creates uncategorized rows without querying categories', async () => {
      const uncategorizedRecord = {
        ...storedRecord,
        categoryId: null,
        category: null,
      };
      prisma.transaction.create
        .mockResolvedValueOnce(uncategorizedRecord)
        .mockResolvedValueOnce(uncategorizedRecord);

      const result = await service.createBulk(
        userId,
        bulkDto([
          { ...expenseRow, categoryId: undefined },
          { ...expenseRow, categoryId: null },
        ]),
      );

      expect(prisma.category.findMany).not.toHaveBeenCalled();
      expect(prisma.transaction.create).toHaveBeenCalledTimes(2);
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          data: expect.objectContaining({ categoryId: null }),
        }),
      );
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          data: expect.objectContaining({ categoryId: null }),
        }),
      );
      expect(result.count).toBe(2);
    });

    it('rejects an empty list with BULK_EMPTY', async () => {
      const error = await service
        .createBulk(userId, bulkDto([]))
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(getBulkErrorBody(error)).toMatchObject({
        message: BULK_EMPTY_MESSAGE,
        code: BULK_EMPTY_CODE,
      });
      expect(prisma.category.findMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects more rows than the configured maximum with BULK_LIMIT_EXCEEDED', async () => {
      const configuredService = new TransactionsService(
        prisma as unknown as PrismaService,
        { get: vi.fn().mockReturnValue('2') } as unknown as ConfigService,
      );

      const error = await configuredService
        .createBulk(userId, bulkDto([expenseRow, expenseRow, expenseRow]))
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(getBulkErrorBody(error)).toMatchObject({
        message: 'You can add up to 2 transactions at a time.',
        code: BULK_LIMIT_EXCEEDED_CODE,
      });
      expect(prisma.category.findMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('uses the default maximum of 50 when BULK_TRANSACTIONS_MAX is not configured', async () => {
      const rows = Array.from({ length: 51 }, () => ({}));
      const error = await service
        .createBulk(userId, bulkDto(rows))
        .catch((caught: unknown) => caught);

      expect(getBulkErrorBody(error)).toMatchObject({
        message: 'You can add up to 50 transactions at a time.',
        code: BULK_LIMIT_EXCEEDED_CODE,
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('collects every row error with its zero-based index and writes nothing', async () => {
      prisma.category.findMany.mockResolvedValue([
        { id: categoryId, type: TransactionType.EXPENSE },
      ]);

      const error = await service
        .createBulk(
          userId,
          bulkDto([
            expenseRow,
            { ...expenseRow, amount: 0 },
            { ...expenseRow, description: '' },
            { ...expenseRow, type: 'TRANSFER' },
            { ...expenseRow, categoryId: 'not-a-uuid' },
            { ...expenseRow, userId: 'someone-else' },
            null,
          ]),
        )
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(BadRequestException);
      const body = getBulkErrorBody(error);
      expect(body).toMatchObject({
        message: BULK_VALIDATION_FAILED_MESSAGE,
        code: BULK_VALIDATION_FAILED_CODE,
      });
      expect(body.errors).toEqual(
        expect.arrayContaining([
          {
            index: 1,
            field: 'amount',
            message: 'Amount must be greater than 0',
          },
          {
            index: 2,
            field: 'description',
            message: 'Description must not be empty',
          },
          {
            index: 3,
            field: 'type',
            message: 'Type must be one of: INCOME, EXPENSE',
          },
          {
            index: 4,
            field: 'categoryId',
            message: 'Category ID must be a valid UUID',
          },
          {
            index: 5,
            field: 'userId',
            message: 'property userId should not exist',
          },
          {
            index: 6,
            field: 'transaction',
            message: 'Transaction must be an object',
          },
        ]),
      );
      // The invalid-UUID row is not checked against the category table.
      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: [categoryId] },
          userId,
        },
        select: { id: true, type: true },
      });
      expect(prisma.transaction.create).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('caps listed row errors at 100', async () => {
      const rows = Array.from({ length: 50 }, () => ({}));
      const error = await service
        .createBulk(userId, bulkDto(rows))
        .catch((caught: unknown) => caught);

      const body = getBulkErrorBody(error) as { errors: unknown[] };
      expect(body.errors).toHaveLength(BULK_VALIDATION_MAX_ERRORS);
    });

    it('reports missing and foreign categories with the same row error', async () => {
      prisma.category.findMany.mockResolvedValue([]);

      const error = await service
        .createBulk(
          userId,
          bulkDto([
            { ...expenseRow, categoryId: missingCategoryId },
            { ...expenseRow, categoryId: otherUsersCategoryId },
          ]),
        )
        .catch((caught: unknown) => caught);

      expect(getBulkErrorBody(error)).toMatchObject({
        message: BULK_VALIDATION_FAILED_MESSAGE,
        code: BULK_VALIDATION_FAILED_CODE,
        errors: [
          {
            index: 0,
            field: 'categoryId',
            message: CATEGORY_NOT_FOUND_MESSAGE,
          },
          {
            index: 1,
            field: 'categoryId',
            message: CATEGORY_NOT_FOUND_MESSAGE,
          },
        ],
      });
      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: {
          id: {
            in: [missingCategoryId, otherUsersCategoryId],
          },
          userId,
        },
        select: { id: true, type: true },
      });
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('reports a category whose type does not match the transaction type', async () => {
      prisma.category.findMany.mockResolvedValue([
        { id: incomeCategory.id, type: TransactionType.INCOME },
      ]);

      const error = await service
        .createBulk(
          userId,
          bulkDto([{ ...expenseRow, categoryId: incomeCategory.id }]),
        )
        .catch((caught: unknown) => caught);

      expect(getBulkErrorBody(error)).toMatchObject({
        message: BULK_VALIDATION_FAILED_MESSAGE,
        code: BULK_VALIDATION_FAILED_CODE,
        errors: [
          {
            index: 0,
            field: 'categoryId',
            message: CATEGORY_TYPE_MISMATCH_MESSAGE,
          },
        ],
      });
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('maps a concurrent category change during insert to BULK_VALIDATION_FAILED', async () => {
      prisma.category.findMany
        .mockResolvedValueOnce([
          { id: categoryId, type: TransactionType.EXPENSE },
        ])
        .mockResolvedValueOnce([]);
      prisma.$transaction.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Foreign key constraint violated',
          { code: 'P2003', clientVersion: '7.10.1' },
        ),
      );

      const error = await service
        .createBulk(userId, bulkDto([expenseRow]))
        .catch((caught: unknown) => caught);

      expect(getBulkErrorBody(error)).toMatchObject({
        message: BULK_VALIDATION_FAILED_MESSAGE,
        code: BULK_VALIDATION_FAILED_CODE,
        errors: [
          {
            index: 0,
            field: 'categoryId',
            message: CATEGORY_NOT_FOUND_MESSAGE,
          },
        ],
      });
      expect(prisma.category.findMany).toHaveBeenCalledTimes(2);
    });

    it('propagates an insert failure without returning a partial result', async () => {
      const insertError = new Error('insert failed');
      prisma.category.findMany.mockResolvedValue([
        { id: categoryId, type: TransactionType.EXPENSE },
      ]);
      prisma.$transaction.mockRejectedValue(insertError);

      await expect(
        service.createBulk(userId, bulkDto([expenseRow, expenseRow])),
      ).rejects.toBe(insertError);
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('logs only the user id, row count, outcome and duration', async () => {
      const logSpy = vi
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => undefined);
      prisma.category.findMany.mockResolvedValue([
        { id: categoryId, type: TransactionType.EXPENSE },
      ]);
      prisma.transaction.create.mockResolvedValue(storedRecord);

      try {
        await service.createBulk(
          userId,
          bulkDto([
            {
              ...expenseRow,
              description: 'Secret lunch',
              amount: 123.45,
            },
          ]),
        );

        expect(logSpy).toHaveBeenCalledTimes(1);
        const message = String(logSpy.mock.calls[0][0]);
        expect(message).toContain(`userId=${userId}`);
        expect(message).toContain('rows=1');
        expect(message).toContain('outcome=success');
        expect(message).toMatch(/durationMs=\d+/);
        expect(message).not.toContain('Secret lunch');
        expect(message).not.toContain('123.45');
      } finally {
        logSpy.mockRestore();
      }
    });
  });
});
