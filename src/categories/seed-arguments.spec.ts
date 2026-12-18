import { parseSeedTargetUserId, SEED_USAGE } from './seed-arguments.js';

describe('parseSeedTargetUserId', () => {
  const userId = '11111111-1111-4111-8111-111111111111';

  it('returns undefined when no arguments are provided (all users)', () => {
    expect(parseSeedTargetUserId([])).toBeUndefined();
  });

  it('accepts --user=<id> and trims the value', () => {
    expect(parseSeedTargetUserId([`--user=${userId}`])).toBe(userId);
    expect(parseSeedTargetUserId([`--user=  ${userId}  `])).toBe(userId);
  });

  it('accepts --user <id>', () => {
    expect(parseSeedTargetUserId(['--user', userId])).toBe(userId);
    expect(parseSeedTargetUserId(['--user', ` ${userId} `])).toBe(userId);
  });

  it('ignores a leading -- separator forwarded by package managers', () => {
    expect(parseSeedTargetUserId(['--', `--user=${userId}`])).toBe(userId);
    expect(parseSeedTargetUserId(['--', '--user', userId])).toBe(userId);
  });

  it('rejects missing or blank user ids', () => {
    expect(() => parseSeedTargetUserId(['--user'])).toThrow(SEED_USAGE);
    expect(() => parseSeedTargetUserId(['--user='])).toThrow(SEED_USAGE);
    expect(() => parseSeedTargetUserId(['--user=   '])).toThrow(SEED_USAGE);
    expect(() => parseSeedTargetUserId(['--user', '--user=x'])).toThrow(
      SEED_USAGE,
    );
  });

  it('rejects unknown, positional and duplicate user arguments', () => {
    expect(() => parseSeedTargetUserId([`--usr=${userId}`])).toThrow(
      SEED_USAGE,
    );
    expect(() => parseSeedTargetUserId([userId])).toThrow(SEED_USAGE);
    expect(() => parseSeedTargetUserId(['--all'])).toThrow(SEED_USAGE);
    expect(() =>
      parseSeedTargetUserId([
        `--user=${userId}`,
        '--user=22222222-2222-4222-8222-222222222222',
      ]),
    ).toThrow(SEED_USAGE);
  });
});
