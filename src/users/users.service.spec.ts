import { NotFoundException } from '@nestjs/common';
import { DateFormat, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import type { UpdatePreferencesDto } from './dto/update-preferences.dto.js';
import { UsersService } from './users.service.js';

const USER_ID = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
const CATEGORY_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_CATEGORY_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

const profile = {
  id: USER_ID,
  name: 'Ngabo Oreste',
  email: 'oreste@example.com',
  currency: 'RWF',
  countryCode: 'RW',
  dateFormat: DateFormat.DD_MM_YYYY,
  onboardingCompleted: true,
};

function prismaNotFoundError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Record not found', {
    code: 'P2025',
    clientVersion: '7.10.1',
  });
}

describe('UsersService', () => {
  let prisma: {
    user: { update: ReturnType<typeof vi.fn> };
    category: { deleteMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let service: UsersService;

  beforeEach(() => {
    prisma = {
      user: { update: vi.fn().mockResolvedValue(profile) },
      category: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    );
    service = new UsersService(prisma as unknown as PrismaService);
  });

  describe('updatePreferences', () => {
    it('updates only the supplied fields and returns the sanitized profile', async () => {
      const result = await service.updatePreferences(USER_ID, {
        currency: 'RWF',
        countryCode: 'RW',
      } as UpdatePreferencesDto);

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: USER_ID },
        data: { currency: 'RWF', countryCode: 'RW' },
        select: {
          id: true,
          name: true,
          email: true,
          currency: true,
          countryCode: true,
          dateFormat: true,
          onboardingCompleted: true,
        },
      });
      expect(result).toEqual({ user: profile });
    });

    it('allows clearing the optional country code with null', async () => {
      await service.updatePreferences(USER_ID, {
        countryCode: null,
      } as UpdatePreferencesDto);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { countryCode: null },
        }),
      );
    });

    it('maps a missing user to 404', async () => {
      prisma.user.update.mockRejectedValue(prismaNotFoundError());

      await expect(
        service.updatePreferences(USER_ID, {
          dateFormat: DateFormat.YYYY_MM_DD,
        } as UpdatePreferencesDto),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('completeOnboarding', () => {
    const dto: CompleteOnboardingDto = {
      currency: 'RWF',
      countryCode: 'RW',
      dateFormat: DateFormat.DD_MM_YYYY,
      removeCategoryIds: [CATEGORY_ID, CATEGORY_ID, OTHER_CATEGORY_ID],
    };

    it('removes deselected user categories and marks onboarding complete in one transaction', async () => {
      const result = await service.completeOnboarding(USER_ID, dto);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { userId: USER_ID, id: { in: [CATEGORY_ID, OTHER_CATEGORY_ID] } },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: USER_ID },
        data: {
          currency: 'RWF',
          countryCode: 'RW',
          dateFormat: DateFormat.DD_MM_YYYY,
          onboardingCompleted: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          currency: true,
          countryCode: true,
          dateFormat: true,
          onboardingCompleted: true,
        },
      });
      expect(result).toEqual({ user: profile });
    });

    it('skips category deletion when nothing was deselected and omits absent optional fields', async () => {
      await service.completeOnboarding(USER_ID, {
        currency: 'USD',
      } as CompleteOnboardingDto);

      expect(prisma.category.deleteMany).not.toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { currency: 'USD', onboardingCompleted: true },
        }),
      );
    });

    it('propagates failures so preferences are not marked complete if category cleanup fails', async () => {
      const failure = new Error('delete failed');
      prisma.category.deleteMany.mockRejectedValue(failure);

      await expect(service.completeOnboarding(USER_ID, dto)).rejects.toBe(
        failure,
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });
});
