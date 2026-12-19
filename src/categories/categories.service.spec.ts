import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  BULK_CATEGORY_NOT_FOUND_MESSAGE,
  CATEGORY_ALREADY_EXISTS_MESSAGE,
  CATEGORY_NOT_FOUND_MESSAGE,
  CATEGORY_TYPE_IN_USE_MESSAGE,
  CategoriesService,
} from './categories.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

describe('CategoriesService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const categoryId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
  const category = {
    id: categoryId,
    name: 'Food',
    description: 'Food and grocery expenses',
    type: TransactionType.EXPENSE,
    createdAt: new Date('2026-12-17T12:00:00.000Z'),
    updatedAt: new Date('2026-12-17T12:00:00.000Z'),
  };

  const input = {
    name: '  Food  ',
    description: '  Food and grocery expenses  ',
    type: TransactionType.EXPENSE,
  } as CreateCategoryDto;

  let prisma: {
    category: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    transaction: {
      count: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let service: CategoriesService;

  beforeEach(() => {
    prisma = {
      category: {
        findUnique: vi.fn(),
        create: vi.fn(),
        findMany: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn(),
      },
      transaction: {
        count: vi.fn(),
      },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    );
    service = new CategoriesService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    it('checks the composite uniqueness for the user, normalizes input and returns sanitized fields', async () => {
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.category.create.mockResolvedValue(category);

      const result = await service.create(userId, input);

      expect(prisma.category.findUnique).toHaveBeenCalledWith({
        where: {
          userId_name_type: {
            userId,
            name: 'Food',
            type: TransactionType.EXPENSE,
          },
        },
        select: { id: true },
      });
      expect(prisma.category.create).toHaveBeenCalledWith({
        data: {
          userId,
          name: 'Food',
          description: 'Food and grocery expenses',
          type: TransactionType.EXPENSE,
        },
        select: {
          id: true,
          name: true,
          description: true,
          type: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      expect(result).toEqual({ category });
      expect(result.category).not.toHaveProperty('userId');
    });

    it('stores an empty description as null', async () => {
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.category.create.mockResolvedValue({
        ...category,
        description: null,
      });

      await service.create(userId, {
        name: input.name,
        description: '   ',
        type: input.type,
      } as CreateCategoryDto);

      expect(prisma.category.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ description: null }) as unknown,
        }),
      );
    });

    it('rejects a duplicate name and type for the same user with 409', async () => {
      prisma.category.findUnique.mockResolvedValue({ id: categoryId });

      const error = await service
        .create(userId, input)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(error).toMatchObject({
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
        status: 409,
      });
      expect(prisma.category.create).not.toHaveBeenCalled();
    });

    it('maps a concurrent unique-constraint conflict to 409', async () => {
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.category.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Unique constraint failed on the fields: (`userId`,`name`,`type`)',
          { code: 'P2002', clientVersion: '7.10.1' },
        ),
      );

      await expect(service.create(userId, input)).rejects.toMatchObject({
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
        status: 409,
      });
    });

    it('does not swallow unexpected database errors', async () => {
      const dbError = new Error('connect ECONNREFUSED');
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.category.create.mockRejectedValue(dbError);

      await expect(service.create(userId, input)).rejects.toBe(dbError);
    });
  });

  describe('findAll', () => {
    it('scopes by user, orders alphabetically and returns sanitized categories', async () => {
      prisma.category.findMany.mockResolvedValue([category]);

      const result = await service.findAll(userId, {});

      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: { userId },
        orderBy: [{ name: 'asc' }, { type: 'asc' }],
        select: {
          id: true,
          name: true,
          description: true,
          type: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      expect(result).toEqual({ categories: [category] });
    });

    it('filters by type while remaining scoped to the user', async () => {
      prisma.category.findMany.mockResolvedValue([]);

      await service.findAll(userId, { type: TransactionType.INCOME });

      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: { userId, type: TransactionType.INCOME },
        orderBy: [{ name: 'asc' }, { type: 'asc' }],
        select: expect.any(Object) as unknown,
      });
    });
  });

  describe('findOne', () => {
    it('looks up the category by both id and user id', async () => {
      prisma.category.findFirst.mockResolvedValue(category);

      const result = await service.findOne(userId, categoryId);

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: { id: categoryId, userId },
        select: {
          id: true,
          name: true,
          description: true,
          type: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      expect(result).toEqual({ category });
    });

    it('returns 404 when the category is missing or belongs to another user', async () => {
      prisma.category.findFirst.mockResolvedValue(null);

      const error = await service
        .findOne(userId, categoryId)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: CATEGORY_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });
  });

  describe('update', () => {
    const existingCategory = {
      id: categoryId,
      name: 'Food',
      description: 'Food and grocery expenses',
      type: TransactionType.EXPENSE,
    };

    it('updates supplied fields inside a transaction scoped to the user and returns sanitized fields', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.transaction.count.mockResolvedValue(0);
      const updatedCategory = {
        ...category,
        name: 'Dining',
        description: 'Eating out',
        type: TransactionType.INCOME,
      };
      prisma.category.update.mockResolvedValue(updatedCategory);

      const result = await service.update(userId, categoryId, {
        name: '  Dining  ',
        description: '  Eating out  ',
        type: TransactionType.INCOME,
      } as UpdateCategoryDto);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: { id: categoryId, userId },
        select: { id: true, name: true, description: true, type: true },
      });
      expect(prisma.category.findUnique).toHaveBeenCalledWith({
        where: {
          userId_name_type: {
            userId,
            name: 'Dining',
            type: TransactionType.INCOME,
          },
        },
        select: { id: true },
      });
      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: { categoryId, userId },
      });
      expect(prisma.category.update).toHaveBeenCalledWith({
        where: { id: categoryId, userId },
        data: {
          name: 'Dining',
          description: 'Eating out',
          type: TransactionType.INCOME,
        },
        select: {
          id: true,
          name: true,
          description: true,
          type: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      expect(result).toEqual({ category: updatedCategory });
    });

    it('clears a blank description without touching name or type or checking duplicates', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.update.mockResolvedValue({
        ...category,
        description: null,
      });

      const result = await service.update(userId, categoryId, {
        description: '   ',
      } as UpdateCategoryDto);

      expect(prisma.category.findUnique).not.toHaveBeenCalled();
      expect(prisma.transaction.count).not.toHaveBeenCalled();
      expect(prisma.category.update).toHaveBeenCalledWith({
        where: { id: categoryId, userId },
        data: { description: null },
        select: expect.any(Object) as unknown,
      });
      expect(result.category.description).toBeNull();
    });

    it('allows a type change when no transactions reference the category', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.transaction.count.mockResolvedValue(0);
      const updatedCategory = { ...category, type: TransactionType.INCOME };
      prisma.category.update.mockResolvedValue(updatedCategory);

      const result = await service.update(userId, categoryId, {
        type: TransactionType.INCOME,
      } as UpdateCategoryDto);

      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: { categoryId, userId },
      });
      expect(prisma.category.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { type: TransactionType.INCOME },
        }),
      );
      expect(result).toEqual({ category: updatedCategory });
    });

    it('does not check transactions when the supplied type is unchanged', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.update.mockResolvedValue(category);

      await service.update(userId, categoryId, {
        name: 'Meals',
        type: TransactionType.EXPENSE,
      } as UpdateCategoryDto);

      expect(prisma.category.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId_name_type: {
              userId,
              name: 'Meals',
              type: TransactionType.EXPENSE,
            },
          },
        }),
      );
      expect(prisma.transaction.count).not.toHaveBeenCalled();
    });

    it('rejects an update that collides with another category of the same user', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.findUnique.mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
      });

      const error = await service
        .update(userId, categoryId, {
          name: 'Transport',
        } as UpdateCategoryDto)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(error).toMatchObject({
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
        status: 409,
      });
      expect(prisma.transaction.count).not.toHaveBeenCalled();
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('refuses to change type while transactions reference the category', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.transaction.count.mockResolvedValue(2);

      const error = await service
        .update(userId, categoryId, {
          type: TransactionType.INCOME,
        } as UpdateCategoryDto)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(error).toMatchObject({
        message: CATEGORY_TYPE_IN_USE_MESSAGE,
        status: 409,
      });
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('returns 404 when the category is missing or owned by another user', async () => {
      prisma.category.findFirst.mockResolvedValue(null);

      const error = await service
        .update(userId, categoryId, { name: 'Dining' } as UpdateCategoryDto)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: CATEGORY_NOT_FOUND_MESSAGE,
        status: 404,
      });
      expect(prisma.category.findUnique).not.toHaveBeenCalled();
      expect(prisma.transaction.count).not.toHaveBeenCalled();
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('maps a concurrent unique-constraint violation to 409', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.category.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Unique constraint failed on the fields: (`userId`,`name`,`type`)',
          { code: 'P2002', clientVersion: '7.10.1' },
        ),
      );

      await expect(
        service.update(userId, categoryId, {
          name: 'Dining',
        } as UpdateCategoryDto),
      ).rejects.toMatchObject({
        message: CATEGORY_ALREADY_EXISTS_MESSAGE,
        status: 409,
      });
    });

    it('maps a foreign-key violation from a concurrent linked transaction to 409', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.findUnique.mockResolvedValue(null);
      prisma.transaction.count.mockResolvedValue(0);
      prisma.category.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Foreign key constraint violated on the constraint: `transactions_categoryId_userId_type_fkey`',
          { code: 'P2003', clientVersion: '7.10.1' },
        ),
      );

      await expect(
        service.update(userId, categoryId, {
          type: TransactionType.INCOME,
        } as UpdateCategoryDto),
      ).rejects.toMatchObject({
        message: CATEGORY_TYPE_IN_USE_MESSAGE,
        status: 409,
      });
    });

    it('maps a concurrently deleted category to 404', async () => {
      prisma.category.findFirst.mockResolvedValue(existingCategory);
      prisma.category.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'An operation failed because it depends on one or more records that were required but not found.',
          { code: 'P2025', clientVersion: '7.10.1' },
        ),
      );

      await expect(
        service.update(userId, categoryId, {
          description: 'Updated',
        } as UpdateCategoryDto),
      ).rejects.toMatchObject({
        message: CATEGORY_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });

    it('does not swallow unexpected database errors', async () => {
      const dbError = new Error('connect ECONNREFUSED');
      prisma.category.findFirst.mockRejectedValue(dbError);

      await expect(
        service.update(userId, categoryId, {
          name: 'Dining',
        } as UpdateCategoryDto),
      ).rejects.toBe(dbError);
    });
  });

  describe('remove', () => {
    it('deletes only the user-scoped category and returns an empty payload', async () => {
      prisma.category.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.remove(userId, categoryId);

      expect(prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { id: categoryId, userId },
      });
      expect(result).toEqual({});
    });

    it('returns 404 when the category is missing or owned by another user', async () => {
      prisma.category.deleteMany.mockResolvedValue({ count: 0 });

      const error = await service
        .remove(userId, categoryId)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: CATEGORY_NOT_FOUND_MESSAGE,
        status: 404,
      });
    });
  });

  describe('removeBulk', () => {
    const secondId = '7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

    it('deletes all selected categories for the user in one transaction', async () => {
      prisma.category.deleteMany.mockResolvedValue({ count: 2 });

      const result = await service.removeBulk(userId, [categoryId, secondId]);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [categoryId, secondId] }, userId },
      });
      expect(result).toEqual({ deletedCount: 2 });
    });

    it('counts duplicate IDs once', async () => {
      prisma.category.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.removeBulk(userId, [categoryId, categoryId]);

      expect(prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [categoryId] }, userId },
      });
      expect(result).toEqual({ deletedCount: 1 });
    });

    it('returns 404 and deletes nothing when any category is missing or owned by another user', async () => {
      prisma.category.deleteMany.mockResolvedValue({ count: 1 });

      const error = await service
        .removeBulk(userId, [categoryId, secondId])
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).toMatchObject({
        message: BULK_CATEGORY_NOT_FOUND_MESSAGE,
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
  });
});
