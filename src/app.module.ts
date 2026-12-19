import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { APP_FOUNDATION_PROVIDERS } from './common/foundation.providers.js';
import { validateEnvironment } from './config/env.validation.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    PrismaModule,
    AuthModule,
    CategoriesModule,
    TransactionsModule,
    DashboardModule,
    ReportsModule,
    UsersModule,
  ],
  controllers: [AppController],
  providers: [...APP_FOUNDATION_PROVIDERS, AppService],
})
export class AppModule {}
