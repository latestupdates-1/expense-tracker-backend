import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ReportBuilderService } from './report-builder.service.js';
import { ReportExportLimiter } from './report-export-limiter.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ReportsController],
  providers: [ReportsService, ReportBuilderService, ReportExportLimiter],
})
export class ReportsModule {}
