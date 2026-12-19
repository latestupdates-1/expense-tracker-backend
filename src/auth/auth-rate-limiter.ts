import { Injectable } from '@nestjs/common';
import type { RateLimitPolicy } from './auth.config.js';

export interface RateLimitDecision {
  allowed: boolean;
  /** Seconds until the request would be allowed again; 0 when allowed. */
  retryAfterSeconds: number;
}

interface WindowEntry {
  timestamps: number[];
  windowMs: number;
}

const SWEEP_INTERVAL_MS = 60_000;

/**
 * Small in-memory sliding-window limiter behind one interface. State is
 * process-local, so limits are per instance: a multi-instance deployment needs
 * a shared store (for example Redis). Keys are pruned lazily and on a periodic
 * sweep driven by incoming calls, so idle entries do not accumulate forever.
 */
@Injectable()
export class AuthRateLimiter {
  private readonly entries = new Map<string, WindowEntry>();
  private lastSweepAt = 0;

  /**
   * Records a request when the limit allows it. When the limit is already
   * reached the request is denied and nothing is recorded.
   */
  consume(
    key: string,
    policy: RateLimitPolicy,
    now: number = Date.now(),
  ): RateLimitDecision {
    this.maybeSweep(now);
    const entry = this.prune(key, policy, now);
    if (entry.timestamps.length >= policy.limit) {
      return {
        allowed: false,
        retryAfterSeconds: this.retryAfterSeconds(entry.timestamps, policy, now),
      };
    }
    entry.timestamps.push(now);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Checks the limit without recording a request. */
  peek(
    key: string,
    policy: RateLimitPolicy,
    now: number = Date.now(),
  ): RateLimitDecision {
    this.maybeSweep(now);
    const entry = this.prune(key, policy, now);
    if (entry.timestamps.length >= policy.limit) {
      return {
        allowed: false,
        retryAfterSeconds: this.retryAfterSeconds(entry.timestamps, policy, now),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Records an event (for example a failed login) without enforcing a limit. */
  record(
    key: string,
    policy: RateLimitPolicy,
    now: number = Date.now(),
  ): void {
    this.maybeSweep(now);
    const entry = this.prune(key, policy, now);
    entry.timestamps.push(now);
  }

  /** Clears all state; intended for tests. */
  reset(): void {
    this.entries.clear();
    this.lastSweepAt = 0;
  }

  private prune(
    key: string,
    policy: RateLimitPolicy,
    now: number,
  ): WindowEntry {
    const existing = this.entries.get(key);
    const windowStart = now - policy.windowMs;
    if (!existing) {
      const created: WindowEntry = {
        timestamps: [],
        windowMs: policy.windowMs,
      };
      this.entries.set(key, created);
      return created;
    }

    const firstValid = existing.timestamps.findIndex(
      (timestamp) => timestamp > windowStart,
    );
    if (firstValid > 0) {
      existing.timestamps.splice(0, firstValid);
    } else if (firstValid === -1) {
      existing.timestamps.length = 0;
    }
    existing.windowMs = policy.windowMs;
    return existing;
  }

  private retryAfterSeconds(
    timestamps: number[],
    policy: RateLimitPolicy,
    now: number,
  ): number {
    const indexToExpire = Math.max(0, timestamps.length - policy.limit);
    const blockingTimestamp = timestamps[indexToExpire] ?? now;
    const remainingMs = blockingTimestamp + policy.windowMs - now;
    return Math.max(1, Math.ceil(remainingMs / 1_000));
  }

  private maybeSweep(now: number): void {
    if (now - this.lastSweepAt < SWEEP_INTERVAL_MS) {
      return;
    }
    this.lastSweepAt = now;
    for (const [key, entry] of this.entries) {
      const windowStart = now - entry.windowMs;
      const firstValid = entry.timestamps.findIndex(
        (timestamp) => timestamp > windowStart,
      );
      if (firstValid === -1) {
        this.entries.delete(key);
      } else if (firstValid > 0) {
        entry.timestamps.splice(0, firstValid);
      }
    }
  }
}
