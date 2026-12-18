import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DefaultCategoriesModule } from './default-categories.module.js';
import { DefaultCategoriesService } from './default-categories.service.js';
import { parseSeedTargetUserId, SEED_USAGE } from './seed-arguments.js';

@Module({
  imports: [
    // Loads DATABASE_URL from .env in development; real environment variables
    // remain available in deployments. Full app env validation is not needed
    // to run the database seed.
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    DefaultCategoriesModule,
  ],
})
class DefaultCategorySeedModule {}

async function bootstrap(): Promise<void> {
  const targetUserId = parseSeedTargetUserId(process.argv.slice(2));
  const app = await NestFactory.createApplicationContext(
    DefaultCategorySeedModule,
    { logger: ['error', 'warn'] },
  );

  try {
    const summary = await app
      .get(DefaultCategoriesService)
      .seedExistingUsers(targetUserId ? { userId: targetUserId } : undefined);

    if (targetUserId && summary.usersProcessed === 0) {
      process.stderr.write(`No user found with id ${targetUserId}.\n`);
      process.exitCode = 1;
      return;
    }

    process.stdout.write(
      `Seed complete: ${summary.usersProcessed} user(s) processed, ${summary.categoriesCreated} default category row(s) inserted.\n`,
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error: unknown) => {
  if (error instanceof Error && error.message === SEED_USAGE) {
    process.stderr.write(`${SEED_USAGE}\n`);
  } else {
    // Keep CLI failures free of connection strings and stack traces.
    process.stderr.write(
      'Default category seed failed. Verify DATABASE_URL and database connectivity.\n',
    );
  }
  process.exitCode = 1;
});
