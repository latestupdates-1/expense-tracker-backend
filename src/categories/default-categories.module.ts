import { Module } from '@nestjs/common';
import { DefaultCategoriesService } from './default-categories.service.js';

/**
 * Standalone module so both AuthModule (registration) and the optional seed
 * entry point can reuse default category creation without a circular import
 * with CategoriesModule (which imports AuthModule for JwtAuthGuard).
 */
@Module({
  providers: [DefaultCategoriesService],
  exports: [DefaultCategoriesService],
})
export class DefaultCategoriesModule {}
