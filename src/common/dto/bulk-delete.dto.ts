import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsUUID,
} from 'class-validator';

export const BULK_DELETE_MAX_IDS = 100;
export const BULK_DELETE_EMPTY_MESSAGE = 'Add at least one ID.';
export const BULK_DELETE_LIMIT_MESSAGE = `You can delete up to ${BULK_DELETE_MAX_IDS} items at a time.`;

/**
 * Request body for the bulk delete routes:
 * `DELETE /transactions/bulk` and `DELETE /categories/bulk`.
 */
export class BulkDeleteDto {
  @ApiProperty({
    description: `IDs of the records to delete (1 to ${BULK_DELETE_MAX_IDS} UUIDs). Duplicate IDs are counted once.`,
    type: [String],
    minItems: 1,
    maxItems: BULK_DELETE_MAX_IDS,
    example: [
      '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
      '9c3e5d7f-2a4b-4c6d-8e9f-3b5d7f9a1c2e',
    ],
  })
  @IsArray({ message: 'IDs must be an array' })
  @ArrayNotEmpty({ message: BULK_DELETE_EMPTY_MESSAGE })
  @ArrayMaxSize(BULK_DELETE_MAX_IDS, { message: BULK_DELETE_LIMIT_MESSAGE })
  @IsUUID(undefined, {
    each: true,
    message: 'Each ID must be a valid UUID',
  })
  ids: string[];
}
