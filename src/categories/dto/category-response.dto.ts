import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '../../generated/prisma/client.js';

/** Sanitized category data returned to API clients. */
export class CategoryDto {
  @ApiProperty({
    description: 'Category ID',
    example: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
  })
  id: string;

  @ApiProperty({
    description: 'Category name',
    example: 'Food',
  })
  name: string;

  @ApiProperty({
    description: 'Optional category description',
    example: 'Food and grocery expenses',
    type: String,
    nullable: true,
  })
  description: string | null;

  @ApiProperty({
    description: 'Category type',
    enum: TransactionType,
    enumName: 'TransactionType',
    example: TransactionType.EXPENSE,
  })
  type: TransactionType;

  @ApiProperty({
    description: 'Category creation timestamp',
    example: '2026-12-17T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  createdAt: Date;

  @ApiProperty({
    description: 'Category last update timestamp',
    example: '2026-12-17T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  updatedAt: Date;
}

export class CategoryResponseDto {
  @ApiProperty({ type: CategoryDto })
  category: CategoryDto;
}

export class CategoryListResponseDto {
  @ApiProperty({
    description: 'Categories belonging to the authenticated user',
    type: [CategoryDto],
  })
  categories: CategoryDto[];
}
