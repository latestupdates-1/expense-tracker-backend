import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BULK_DELETE_EMPTY_MESSAGE,
  BULK_DELETE_LIMIT_MESSAGE,
  BULK_DELETE_MAX_IDS,
} from '../common/dto/bulk-delete.dto.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CategoryDto } from './dto/category-response.dto.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { FindCategoriesQueryDto } from './dto/find-categories-query.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

const CATEGORY_SELECT = {
  id: true,
  name: true,
  description: true,
  type: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CategorySelect;

export const CATEGORY_ALREADY_EXISTS_MESSAGE = 'Category already exists';
export const CATEGORY_NOT_FOUND_MESSAGE = 'Category not found';
export const CATEGORY_TYPE_IN_USE_MESSAGE =
  'Category type cannot be changed while transactions reference this category';
export const BULK_CATEGORY_NOT_FOUND_MESSAGE =
  'One or more categories were not found';

export interface CategoryResult {
  category: CategoryDto;
}

export interface CategoryListResult {
  categories: CategoryDto[];
}

export interface BulkDeleteResult {
  deletedCount: number;
}

/**
 * Category business logic. Every database operation is scoped by the
 * authenticated user's ID; ownership never comes from request input.
 */
@Injectable()
export class CategoriesService {
  constructor(protected readonly prisma: PrismaService) {}

  async create(
    userId: string,
    dto: CreateCategoryDto,
  ): Promise<CategoryResult> {
    const name = dto.name.trim();
    const description = dto.description?.trim() || null;

    const existing = await this.prisma.category.findUnique({
      where: { userId_name_type: { userId, name, type: dto.type } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(CATEGORY_ALREADY_EXISTS_MESSAGE);
    }

    try {
      const category = await this.prisma.category.create({
        data: { userId, name, description, type: dto.type },
        select: CATEGORY_SELECT,
      });
      return { category };
    } catch (error) {
      // Guards against concurrent creates that passed the check above.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(CATEGORY_ALREADY_EXISTS_MESSAGE);
      }
      throw error;
    }
  }

  async findAll(
    userId: string,
    query: FindCategoriesQueryDto,
  ): Promise<CategoryListResult> {
    const categories = await this.prisma.category.findMany({
      where: {
        userId,
        ...(query.type ? { type: query.type } : {}),
      },
      orderBy: [{ name: 'asc' }, { type: 'asc' }],
      select: CATEGORY_SELECT,
    });

    return { categories };
  }

  async findOne(userId: string, id: string): Promise<CategoryResult> {
    // Matching on both id and userId makes another user's category look
    // identical to a missing one (404) and never leaks its existence.
    const category = await this.prisma.category.findFirst({
      where: { id, userId },
      select: CATEGORY_SELECT,
    });

    if (!category) {
      throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
    }

    return { category };
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<CategoryResult> {
    try {
      const category = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.category.findFirst({
          where: { id, userId },
          select: { id: true, name: true, description: true, type: true },
        });
        if (!existing) {
          throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
        }

        const nextName =
          dto.name === undefined ? existing.name : dto.name.trim();
        const nextType = dto.type ?? existing.type;
        const nextDescription =
          dto.description === undefined
            ? existing.description
            : dto.description?.trim() || null;

        // Only re-check uniqueness when the composite key can change; the
        // category itself must not count as its own duplicate.
        if (nextName !== existing.name || nextType !== existing.type) {
          const duplicate = await tx.category.findUnique({
            where: {
              userId_name_type: {
                userId,
                name: nextName,
                type: nextType,
              },
            },
            select: { id: true },
          });
          if (duplicate && duplicate.id !== existing.id) {
            throw new ConflictException(CATEGORY_ALREADY_EXISTS_MESSAGE);
          }
        }

        // Transactions reference (categoryId, userId, type) via a composite
        // foreign key, so the type must stay compatible with any linked rows.
        if (nextType !== existing.type) {
          const linkedTransactions = await tx.transaction.count({
            where: { categoryId: existing.id, userId },
          });
          if (linkedTransactions > 0) {
            throw new ConflictException(CATEGORY_TYPE_IN_USE_MESSAGE);
          }
        }

        return tx.category.update({
          where: { id: existing.id, userId },
          data: {
            ...(dto.name !== undefined ? { name: nextName } : {}),
            ...(dto.description !== undefined
              ? { description: nextDescription }
              : {}),
            ...(dto.type !== undefined ? { type: nextType } : {}),
          },
          select: CATEGORY_SELECT,
        });
      });

      return { category };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        // Concurrent creates/updates that passed the duplicate check above.
        if (error.code === 'P2002') {
          throw new ConflictException(CATEGORY_ALREADY_EXISTS_MESSAGE);
        }
        // Backstop for a transaction inserted between the count check and the
        // update: the composite foreign key rejects the type change.
        if (error.code === 'P2003') {
          throw new ConflictException(CATEGORY_TYPE_IN_USE_MESSAGE);
        }
        if (error.code === 'P2025') {
          throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
        }
      }
      throw error;
    }
  }

  async remove(userId: string, id: string): Promise<Record<string, never>> {
    // A single user-scoped DELETE is atomic. The database's composite foreign
    // key (ON DELETE SET NULL ("categoryId")) preserves linked transactions
    // and only clears their categoryId. Another user's category deletes zero
    // rows and is indistinguishable from a missing one.
    const { count } = await this.prisma.category.deleteMany({
      where: { id, userId },
    });

    if (count === 0) {
      throw new NotFoundException(CATEGORY_NOT_FOUND_MESSAGE);
    }

    return {};
  }

  /**
   * Deletes several categories in one atomic database transaction. Linked
   * transactions are preserved by the foreign key and become uncategorized.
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
      const { count } = await tx.category.deleteMany({
        where: { id: { in: uniqueIds }, userId },
      });

      if (count !== uniqueIds.length) {
        throw new NotFoundException(BULK_CATEGORY_NOT_FOUND_MESSAGE);
      }

      return count;
    });

    return { deletedCount };
  }
}
