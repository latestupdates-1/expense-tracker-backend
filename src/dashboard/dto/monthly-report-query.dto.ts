import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const MONTHLY_REPORT_DEFAULT_MONTHS = 12;
export const MONTHLY_REPORT_MIN_YEAR = 1970;
export const MONTHLY_REPORT_MAX_YEAR = 2100;
export const MONTHLY_REPORT_MIN_MONTHS = 1;
export const MONTHLY_REPORT_MAX_MONTHS = 12;

export class MonthlyReportQueryDto {
  @ApiPropertyOptional({
    description:
      'Calendar year (UTC) to report on. Defaults to the current UTC year when omitted.',
    example: 2026,
    type: Number,
    minimum: MONTHLY_REPORT_MIN_YEAR,
    maximum: MONTHLY_REPORT_MAX_YEAR,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Year must be an integer' })
  @Min(MONTHLY_REPORT_MIN_YEAR, {
    message: `Year must be at least ${MONTHLY_REPORT_MIN_YEAR}`,
  })
  @Max(MONTHLY_REPORT_MAX_YEAR, {
    message: `Year must not exceed ${MONTHLY_REPORT_MAX_YEAR}`,
  })
  year?: number;

  @ApiPropertyOptional({
    description:
      'Number of consecutive calendar months to return, starting with January of the selected year (1-12). Defaults to 12. For example, year=2026&months=3 returns January, February and March 2026 in chronological order.',
    example: MONTHLY_REPORT_DEFAULT_MONTHS,
    type: Number,
    minimum: MONTHLY_REPORT_MIN_MONTHS,
    maximum: MONTHLY_REPORT_MAX_MONTHS,
    default: MONTHLY_REPORT_DEFAULT_MONTHS,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Months must be an integer' })
  @Min(MONTHLY_REPORT_MIN_MONTHS, {
    message: `Months must be at least ${MONTHLY_REPORT_MIN_MONTHS}`,
  })
  @Max(MONTHLY_REPORT_MAX_MONTHS, {
    message: `Months must not exceed ${MONTHLY_REPORT_MAX_MONTHS}`,
  })
  months?: number;
}
