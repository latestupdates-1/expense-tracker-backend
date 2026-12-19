import { ReportExportLimiter } from './report-export-limiter.js';

describe('ReportExportLimiter', () => {
  it('allows at most two concurrent exports per user', () => {
    const limiter = new ReportExportLimiter();
    const first = limiter.acquire('user-a');
    const second = limiter.acquire('user-a');

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(limiter.acquire('user-a')).toBeNull();
    expect(limiter.activeCount('user-a')).toBe(2);

    first?.();
    expect(limiter.acquire('user-a')).not.toBeNull();
    expect(limiter.activeCount('user-a')).toBe(2);
  });

  it('does not block a different user and releases idempotently', () => {
    const limiter = new ReportExportLimiter();
    const first = limiter.acquire('user-a')!;
    limiter.acquire('user-a');

    expect(limiter.acquire('user-b')).not.toBeNull();
    first();
    first();
    expect(limiter.activeCount('user-a')).toBe(1);
  });
});
