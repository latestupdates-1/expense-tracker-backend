import { parseDurationToMs, parseDurationToSeconds } from './duration.js';

describe('duration parsing', () => {
  it.each([
    ['900s', 900_000],
    ['15m', 900_000],
    ['1h', 3_600_000],
    ['7d', 604_800_000],
  ])('parses %s', (value, expectedMs) => {
    expect(parseDurationToMs(value)).toBe(expectedMs);
  });

  it('converts to seconds', () => {
    expect(parseDurationToSeconds('1h')).toBe(3_600);
    expect(parseDurationToSeconds('15m')).toBe(900);
  });

  it.each(['', '0s', '0m', 'forever', '-5m', '1.5h', '10', '1h30m', '1w'])(
    'rejects invalid duration %j',
    (value) => {
      expect(() => parseDurationToMs(value)).toThrow(/duration/i);
    },
  );

  it('rejects durations that overflow safe integer arithmetic', () => {
    expect(() => parseDurationToMs('999999999d')).toThrow(/too large/i);
  });
});
