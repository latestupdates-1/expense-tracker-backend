import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;
const AUTH_CODE_RETENTION_MS = 24 * 60 * 60 * 1_000;

export interface AuthCleanupResult {
  deletedAuthCodes: number;
  deletedTrustedDevices: number;
}

/**
 * Removes stale auth rows once at startup and then hourly. The timer is
 * in-process (one schedule per instance); with multiple instances each runs
 * the same idempotent delete, which is harmless.
 */
@Injectable()
export class AuthCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthCleanupService.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.runCleanupSafely();
    this.timer = setInterval(() => {
      void this.runCleanupSafely();
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async runCleanupSafely(): Promise<void> {
    try {
      const result = await this.cleanupExpired();
      if (
        result.deletedAuthCodes > 0 ||
        result.deletedTrustedDevices > 0
      ) {
        this.logger.log(
          `Auth cleanup removed authCodes=${result.deletedAuthCodes} trustedDevices=${result.deletedTrustedDevices}`,
        );
      }
    } catch {
      // Cleanup is housekeeping and must never stop the server or spam logs.
      this.logger.warn('Scheduled auth cleanup failed');
    }
  }

  /** Deletes stale rows using the supplied clock; exported for unit tests. */
  async cleanupExpired(now: Date = new Date()): Promise<AuthCleanupResult> {
    const authCodeCutoff = new Date(now.getTime() - AUTH_CODE_RETENTION_MS);
    const [authCodes, trustedDevices] = await Promise.all([
      this.prisma.authCode.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: authCodeCutoff } },
            { consumedAt: { lt: authCodeCutoff } },
          ],
        },
      }),
      this.prisma.trustedDevice.deleteMany({
        where: { expiresAt: { lt: now } },
      }),
    ]);

    return {
      deletedAuthCodes: authCodes.count,
      deletedTrustedDevices: trustedDevices.count,
    };
  }
}
