import { Injectable } from '@nestjs/common';
import { REPORT_MAX_CONCURRENT_EXPORTS } from './report-config.js';

/**
 * In-memory per-user export concurrency guard. A slot is held for the entire
 * request, including while the response is streaming. This is deliberately
 * process-local; a multi-instance deployment would need a shared limiter.
 */
@Injectable()
export class ReportExportLimiter {
  private readonly activeByUser = new Map<string, number>();

  acquire(userId: string): (() => void) | null {
    const current = this.activeByUser.get(userId) ?? 0;
    if (current >= REPORT_MAX_CONCURRENT_EXPORTS) {
      return null;
    }

    this.activeByUser.set(userId, current + 1);
    let released = false;

    return () => {
      if (released) {
        return;
      }
      released = true;

      const active = this.activeByUser.get(userId) ?? 0;
      if (active <= 1) {
        this.activeByUser.delete(userId);
      } else {
        this.activeByUser.set(userId, active - 1);
      }
    };
  }

  activeCount(userId: string): number {
    return this.activeByUser.get(userId) ?? 0;
  }
}
