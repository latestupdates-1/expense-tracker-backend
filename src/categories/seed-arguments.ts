export const SEED_USAGE =
  'Usage: node dist/categories/seed-default-categories.js [--user=<user-id>]';

/**
 * Parses default-category seed CLI arguments.
 *
 * Accepts an optional `--` separator (forwarded by pnpm/prisma), and either
 * `--user=<id>` or `--user <id>`. Any other argument is rejected so a typo can
 * never silently broaden a targeted seed into an all-users run.
 */
export function parseSeedTargetUserId(
  args: readonly string[],
): string | undefined {
  let targetUserId: string | undefined;
  let index = 0;

  while (index < args.length) {
    const arg = args[index];

    if (arg === '--') {
      index += 1;
      continue;
    }

    if (arg === '--user') {
      const value = args[index + 1]?.trim();
      if (!value || value.startsWith('--') || targetUserId !== undefined) {
        throw new Error(SEED_USAGE);
      }
      targetUserId = value;
      index += 2;
      continue;
    }

    if (arg.startsWith('--user=')) {
      const value = arg.slice('--user='.length).trim();
      if (!value || targetUserId !== undefined) {
        throw new Error(SEED_USAGE);
      }
      targetUserId = value;
      index += 1;
      continue;
    }

    throw new Error(SEED_USAGE);
  }

  return targetUserId;
}
