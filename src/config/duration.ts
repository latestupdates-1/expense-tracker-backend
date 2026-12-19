/** Positive duration such as `900s`, `15m`, `1h` or `7d`. */
export const DURATION_PATTERN = /^([1-9]\d{0,8})(s|m|h|d)$/;

const UNIT_MS = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

export function parseDurationToMs(value: string): number {
  const match = DURATION_PATTERN.exec(value);
  if (!match) {
    throw new Error(
      'Invalid duration. Use a positive value such as 900s, 15m, 1h or 7d',
    );
  }

  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof UNIT_MS;
  const milliseconds = amount * UNIT_MS[unit];

  if (!Number.isSafeInteger(milliseconds)) {
    throw new Error('Duration is too large');
  }

  return milliseconds;
}

export function parseDurationToSeconds(value: string): number {
  return parseDurationToMs(value) / 1_000;
}
