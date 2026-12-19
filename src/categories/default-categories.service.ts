import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_CATEGORIES } from './default-categories.js';

/** Minimal client surface needed to insert categories (root client or tx). */
export type DefaultCategorySeedClient = Pick<
  Prisma.TransactionClient,
  'category'
>;

export interface DefaultCategorySeedSummary {
  usersProcessed: number;
  categoriesCreated: number;
}

export interface DefaultCategorySeedOptions {
  /** Restrict seeding to a single user; omit to seed every existing user. */
  userId?: string;
}

@Injectable()
export class DefaultCategoriesService {
  constructor(protected readonly prisma: PrismaService) {}

  /**
   * Inserts any missing default categories for one user. `skipDuplicates`
   * relies on the `(userId, name, type)` unique constraint: existing rows
   * (including customized defaults or user-created categories) are never
   * overwritten, and repeat calls insert nothing.
   */
  async createDefaultsForUser(
    userId: string,
    client: DefaultCategorySeedClient = this.prisma,
  ): Promise<number> {
    const { count } = await client.category.createMany({
      data: DEFAULT_CATEGORIES.map(({ name, type }) => ({
        userId,
        name,
        type,
      })),
      skipDuplicates: true,
    });

    return count;
  }

  /**
   * Adds missing defaults for existing users. Only inserts categories; never
   * updates or deletes users, transactions, or existing categories.
   */
  async seedExistingUsers(
    options: DefaultCategorySeedOptions = {},
  ): Promise<DefaultCategorySeedSummary> {
    const users = await this.prisma.user.findMany({
      where: options.userId ? { id: options.userId } : undefined,
      select: { id: true },
    });

    let categoriesCreated = 0;
    for (const user of users) {
      categoriesCreated += await this.createDefaultsForUser(user.id);
    }

    return { usersProcessed: users.length, categoriesCreated };
  }
}
