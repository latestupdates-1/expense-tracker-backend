import { TransactionType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_CATEGORIES } from './default-categories.js';
import {
  DefaultCategoriesService,
  type DefaultCategorySeedClient,
} from './default-categories.service.js';

describe('DefaultCategoriesService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';

  let prisma: {
    user: { findMany: ReturnType<typeof vi.fn> };
    category: { createMany: ReturnType<typeof vi.fn> };
  };
  let service: DefaultCategoriesService;

  beforeEach(() => {
    prisma = {
      user: { findMany: vi.fn() },
      category: { createMany: vi.fn() },
    };
    service = new DefaultCategoriesService(prisma as unknown as PrismaService);
  });

  describe('DEFAULT_CATEGORIES', () => {
    it('defines the expected income and expense defaults without descriptions', () => {
      const income = DEFAULT_CATEGORIES.filter(
        (category) => category.type === TransactionType.INCOME,
      ).map((category) => category.name);
      const expense = DEFAULT_CATEGORIES.filter(
        (category) => category.type === TransactionType.EXPENSE,
      ).map((category) => category.name);

      expect(income).toEqual([
        'Salary',
        'Freelancing',
        'Business',
        'Investments',
        'Other Income',
      ]);
      expect(expense).toEqual([
        'Food',
        'Transport',
        'Housing',
        'Healthcare',
        'Education',
        'Shopping',
        'Entertainment',
        'Utilities',
        'Other Expenses',
      ]);
      expect(DEFAULT_CATEGORIES).toHaveLength(14);
      for (const category of DEFAULT_CATEGORIES) {
        expect(Object.keys(category).sort()).toEqual(['name', 'type']);
      }
    });

    it('has unique name and type pairs that fit the category constraints', () => {
      const keys = DEFAULT_CATEGORIES.map(
        (category) => `${category.type}:${category.name}`,
      );

      expect(new Set(keys).size).toBe(DEFAULT_CATEGORIES.length);
      for (const category of DEFAULT_CATEGORIES) {
        expect(category.name).toBe(category.name.trim());
        expect(category.name.length).toBeGreaterThanOrEqual(2);
        expect(category.name.length).toBeLessThanOrEqual(100);
      }
    });
  });

  describe('createDefaultsForUser', () => {
    it('inserts every default for the user with skipDuplicates and returns the inserted count', async () => {
      prisma.category.createMany.mockResolvedValue({ count: 14 });

      const count = await service.createDefaultsForUser(userId);

      expect(count).toBe(14);
      expect(prisma.category.createMany).toHaveBeenCalledTimes(1);
      expect(prisma.category.createMany).toHaveBeenCalledWith({
        data: DEFAULT_CATEGORIES.map(({ name, type }) => ({
          userId,
          name,
          type,
        })),
        skipDuplicates: true,
      });
    });

    it('sends only userId, name and type for each default row', async () => {
      prisma.category.createMany.mockResolvedValue({ count: 14 });

      await service.createDefaultsForUser(userId);

      const rows = prisma.category.createMany.mock.calls[0][0].data as Array<
        Record<string, unknown>
      >;
      expect(rows).toHaveLength(14);
      for (const row of rows) {
        expect(Object.keys(row).sort()).toEqual(['name', 'type', 'userId']);
        expect(row.userId).toBe(userId);
      }
    });

    it('uses the provided transaction client instead of the root client', async () => {
      const tx = {
        category: { createMany: vi.fn().mockResolvedValue({ count: 14 }) },
      };

      const count = await service.createDefaultsForUser(
        userId,
        tx as unknown as DefaultCategorySeedClient,
      );

      expect(count).toBe(14);
      expect(tx.category.createMany).toHaveBeenCalledWith({
        data: DEFAULT_CATEGORIES.map(({ name, type }) => ({
          userId,
          name,
          type,
        })),
        skipDuplicates: true,
      });
      expect(prisma.category.createMany).not.toHaveBeenCalled();
    });

    it('returns 0 when every default already exists for the user', async () => {
      prisma.category.createMany.mockResolvedValue({ count: 0 });

      await expect(service.createDefaultsForUser(userId)).resolves.toBe(0);
      expect(prisma.category.createMany).toHaveBeenCalledWith(
        expect.objectContaining({ skipDuplicates: true }),
      );
    });

    it('propagates database failures so callers can roll back', async () => {
      const error = new Error('create failed');
      prisma.category.createMany.mockRejectedValue(error);

      await expect(service.createDefaultsForUser(userId)).rejects.toBe(error);
    });
  });

  describe('seedExistingUsers', () => {
    it('seeds every user by default and sums inserted categories', async () => {
      prisma.user.findMany.mockResolvedValue([
        { id: userId },
        { id: otherUserId },
      ]);
      prisma.category.createMany
        .mockResolvedValueOnce({ count: 14 })
        .mockResolvedValueOnce({ count: 12 });

      const summary = await service.seedExistingUsers();

      expect(summary).toEqual({ usersProcessed: 2, categoriesCreated: 26 });
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: undefined,
        select: { id: true },
      });
      expect(prisma.category.createMany).toHaveBeenCalledTimes(2);
      const firstRows = prisma.category.createMany.mock.calls[0][0]
        .data as Array<{
        userId: string;
      }>;
      const secondRows = prisma.category.createMany.mock.calls[1][0]
        .data as Array<{ userId: string }>;
      expect(firstRows.every((row) => row.userId === userId)).toBe(true);
      expect(secondRows.every((row) => row.userId === otherUserId)).toBe(true);
    });

    it('restricts seeding to the requested user when userId is provided', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: userId }]);
      prisma.category.createMany.mockResolvedValue({ count: 13 });

      const summary = await service.seedExistingUsers({ userId });

      expect(summary).toEqual({ usersProcessed: 1, categoriesCreated: 13 });
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { id: userId },
        select: { id: true },
      });
      expect(prisma.category.createMany).toHaveBeenCalledTimes(1);
    });

    it('returns a zeroed summary when no matching users exist', async () => {
      prisma.user.findMany.mockResolvedValue([]);

      const summary = await service.seedExistingUsers({ userId });

      expect(summary).toEqual({ usersProcessed: 0, categoriesCreated: 0 });
      expect(prisma.category.createMany).not.toHaveBeenCalled();
    });
  });
});
