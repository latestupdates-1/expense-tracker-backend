import { Injectable, NotFoundException } from '@nestjs/common';
import type { CurrentUserDto } from '../auth/dto/current-user-response.dto.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import { UpdatePreferencesDto } from './dto/update-preferences.dto.js';

const USER_PREFERENCES_SELECT = {
  id: true,
  name: true,
  email: true,
  currency: true,
  countryCode: true,
  dateFormat: true,
  onboardingCompleted: true,
} satisfies Prisma.UserSelect;

export interface UserProfileResult {
  user: CurrentUserDto;
}

interface PreferenceUpdateData {
  currency?: string;
  countryCode?: string | null;
  dateFormat?: UpdatePreferencesDto['dateFormat'];
  onboardingCompleted?: boolean;
}

/**
 * Financial preference and onboarding persistence. Every operation is scoped
 * to the authenticated user ID supplied by the JWT guard.
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<UserProfileResult> {
    const data = this.buildPreferenceData(dto);
    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data,
        select: USER_PREFERENCES_SELECT,
      });
      return { user };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found');
      }
      throw error;
    }
  }

  /**
   * Saves all onboarding preferences, removes deselected categories and marks
   * onboarding complete atomically. Category removal is scoped by userId, so
   * unknown or foreign IDs are ignored rather than leaking their existence.
   */
  async completeOnboarding(
    userId: string,
    dto: CompleteOnboardingDto,
  ): Promise<UserProfileResult> {
    const removeCategoryIds = dto.removeCategoryIds
      ? [...new Set(dto.removeCategoryIds)]
      : [];

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        if (removeCategoryIds.length > 0) {
          await tx.category.deleteMany({
            where: { userId, id: { in: removeCategoryIds } },
          });
        }

        return tx.user.update({
          where: { id: userId },
          data: {
            ...this.buildPreferenceData(dto),
            onboardingCompleted: true,
          },
          select: USER_PREFERENCES_SELECT,
        });
      });

      return { user };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found');
      }
      throw error;
    }
  }

  private buildPreferenceData(dto: {
    currency?: string;
    countryCode?: string | null;
    dateFormat?: UpdatePreferencesDto['dateFormat'];
  }): PreferenceUpdateData {
    const data: PreferenceUpdateData = {};

    if (dto.currency !== undefined) {
      data.currency = dto.currency;
    }
    if (dto.countryCode !== undefined) {
      data.countryCode =
        dto.countryCode === null
          ? null
          : dto.countryCode.trim().toUpperCase() || null;
    }
    if (dto.dateFormat !== undefined) {
      data.dateFormat = dto.dateFormat;
    }

    return data;
  }
}
