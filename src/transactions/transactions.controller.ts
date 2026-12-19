import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CATEGORY_NOT_FOUND_MESSAGE } from '../categories/categories.service.js';
import { BulkDeleteDto } from '../common/dto/bulk-delete.dto.js';
import { ResponseMessage } from '../common/decorators/response-message.decorator.js';
import {
  ApiNoContent,
  ApiStandardErrors,
  ApiSuccessResponse,
} from '../common/swagger/api-responses.js';
import { SWAGGER_COOKIE_AUTH } from '../config/swagger.config.js';
import { TransactionType } from '../generated/prisma/client.js';
import {
  CreateTransactionDto,
  parseCreateTransactionInput,
  TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
} from './dto/create-transaction.dto.js';
import { BulkCreateTransactionsDto } from './dto/bulk-create-transactions.dto.js';
import { FindTransactionsQueryDto } from './dto/find-transactions-query.dto.js';
import {
  BulkCreateTransactionsResponseDto,
  TransactionListResponseDto,
  TransactionResponseDto,
} from './dto/transaction-response.dto.js';
import { UpdateTransactionDto } from './dto/update-transaction.dto.js';
import {
  BULK_VALIDATION_FAILED_CODE,
  BULK_VALIDATION_FAILED_MESSAGE,
  type BulkCreateTransactionsResult,
  type BulkDeleteResult,
  BULK_TRANSACTION_NOT_FOUND_MESSAGE,
  CATEGORY_TYPE_MISMATCH_MESSAGE,
  TRANSACTION_NOT_FOUND_MESSAGE,
  TransactionsService,
} from './transactions.service.js';

const CATEGORY_ID_EXAMPLE = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
const TRANSACTION_ID_EXAMPLE = '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d';

const AMOUNT_VALIDATION_ERROR = {
  errors: [
    {
      field: 'amount',
      message: TRANSACTION_AMOUNT_DECIMAL_MESSAGE,
    },
  ],
};
const LIST_QUERY_VALIDATION_ERROR = {
  errors: [{ field: 'limit', message: 'Limit must not exceed 100' }],
};
const TRANSACTION_ID_VALIDATION_ERROR = {
  errors: [{ field: 'id', message: 'Transaction ID must be a valid UUID' }],
};

const parseTransactionIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException({
      message: 'Validation failed',
      errors: [{ field: 'id', message: 'Transaction ID must be a valid UUID' }],
    }),
});

const TRANSACTION_EXAMPLE = {
  id: TRANSACTION_ID_EXAMPLE,
  description: 'Lunch with the team',
  amount: '25.50',
  type: TransactionType.EXPENSE,
  transactionDate: '2026-12-17',
  categoryId: CATEGORY_ID_EXAMPLE,
  category: {
    id: CATEGORY_ID_EXAMPLE,
    name: 'Food',
    type: TransactionType.EXPENSE,
  },
  createdAt: '2026-12-17T12:00:00.000Z',
  updatedAt: '2026-12-17T12:00:00.000Z',
};

/**
 * Transaction routes. Handlers take the owner from `@CurrentUser('id')` and
 * never from request input.
 */
@ApiTags('Transactions')
@ApiCookieAuth(SWAGGER_COOKIE_AUTH)
@UseGuards(JwtAuthGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(protected readonly transactionsService: TransactionsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Transaction created successfully')
  @ApiOperation({
    summary: 'Create a transaction for the authenticated user',
    description:
      'Creates an income or expense owned by the authenticated user. When categoryId is supplied, the category must exist, belong to the same user, and have the same type as the transaction: a missing or unowned category returns 404 "Category not found", and a type mismatch returns 400 "Category type does not match transaction type". Amounts are returned as two-decimal strings.',
  })
  @ApiBody({ type: CreateTransactionDto })
  @ApiSuccessResponse({
    status: HttpStatus.CREATED,
    type: TransactionResponseDto,
    message: 'Transaction created successfully',
    example: { transaction: TRANSACTION_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 404, 500, {
    400: AMOUNT_VALIDATION_ERROR,
    404: {
      description:
        'Category not found or does not belong to the authenticated user',
      message: CATEGORY_NOT_FOUND_MESSAGE,
    },
  })
  async create(@CurrentUser('id') userId: string, @Body() body: unknown) {
    return this.transactionsService.create(
      userId,
      // The shared validator uses the same DTO, rules and error shape as the
      // global ValidationPipe did before the bulk endpoint reused it.
      await parseCreateTransactionInput(body),
    );
  }

  @Post('bulk')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage((data) => {
    const { count } = data as BulkCreateTransactionsResult;
    return `${count} transaction${count === 1 ? '' : 's'} created`;
  })
  @ApiOperation({
    summary: 'Create multiple transactions atomically',
    description:
      'Creates 1 to BULK_TRANSACTIONS_MAX (default 50) transactions for the authenticated user in one atomic database transaction. Every row is validated with the same rules as POST /transactions and all row errors are returned together with zero-based indices; no row is saved when any row is invalid. Categories must exist, belong to the authenticated user, and match the transaction type. Created transactions are returned in submitted order in the same shape as POST /transactions.',
  })
  @ApiBody({ type: BulkCreateTransactionsDto })
  @ApiSuccessResponse({
    status: HttpStatus.CREATED,
    type: BulkCreateTransactionsResponseDto,
    message: '1 transaction created',
    example: { count: 1, transactions: [TRANSACTION_EXAMPLE] },
  })
  @ApiStandardErrors(400, 401, 500, {
    400: {
      description:
        'Validation failed, empty list, limit exceeded, or a missing/unowned/mismatched category',
      message: BULK_VALIDATION_FAILED_MESSAGE,
      code: BULK_VALIDATION_FAILED_CODE,
      errors: [
        {
          index: 0,
          field: 'amount',
          message: 'Amount must be greater than 0',
        },
        {
          index: 2,
          field: 'categoryId',
          message: CATEGORY_TYPE_MISMATCH_MESSAGE,
        },
      ],
    },
  })
  createBulk(
    @CurrentUser('id') userId: string,
    @Body() dto: BulkCreateTransactionsDto,
  ) {
    return this.transactionsService.createBulk(userId, dto);
  }

  @Get()
  @ResponseMessage('Transactions retrieved successfully')
  @ApiOperation({
    summary: "List the authenticated user's transactions",
    description:
      'Returns only transactions owned by the authenticated user with embedded category summaries. All filters are optional and combine with AND. Results are paginated (page defaults to 1, limit defaults to 20 and is capped at 100); a page beyond the last page returns an empty transactions array. Results are ordered by transactionDate desc by default with deterministic tie-breakers. startDate and endDate are inclusive YYYY-MM-DD dates in UTC; startDate later than endDate returns 400. search matches descriptions case-insensitively and treats % and _ literally; surrounding whitespace is trimmed and blank searches are ignored. Amounts are returned as two-decimal strings.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: TransactionListResponseDto,
    message: 'Transactions retrieved successfully',
    example: {
      transactions: [TRANSACTION_EXAMPLE],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    },
  })
  @ApiStandardErrors(400, 401, 500, {
    400: LIST_QUERY_VALIDATION_ERROR,
  })
  findAll(
    @CurrentUser('id') userId: string,
    @Query() query: FindTransactionsQueryDto,
  ) {
    return this.transactionsService.findAll(userId, query);
  }

  @Get(':id')
  @ResponseMessage('Transaction retrieved successfully')
  @ApiOperation({
    summary: 'Retrieve one transaction owned by the authenticated user',
    description:
      'Returns a single transaction owned by the authenticated user with its category summary. A missing transaction and another user\'s transaction both return 404 "Transaction not found".',
  })
  @ApiParam({
    name: 'id',
    description: 'Transaction ID (UUID)',
    example: TRANSACTION_ID_EXAMPLE,
    format: 'uuid',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: TransactionResponseDto,
    message: 'Transaction retrieved successfully',
    example: { transaction: TRANSACTION_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 404, 500, {
    400: TRANSACTION_ID_VALIDATION_ERROR,
    404: {
      description: 'Transaction not found',
      message: TRANSACTION_NOT_FOUND_MESSAGE,
    },
  })
  findOne(
    @CurrentUser('id') userId: string,
    @Param('id', parseTransactionIdPipe) id: string,
  ) {
    return this.transactionsService.findOne(userId, id);
  }

  @Patch(':id')
  @ResponseMessage('Transaction updated successfully')
  @ApiOperation({
    summary: 'Update a transaction owned by the authenticated user',
    description:
      'Updates the supplied fields only; omitted fields keep their existing values. At least one field is required. Amounts must be positive with at most 2 decimal places and are returned as two-decimal strings. When categoryId is supplied, the category must exist, belong to the authenticated user, and match the resulting transaction type: a missing or unowned category returns 404 "Category not found" and a mismatch returns 400 "Category type does not match transaction type". If the type changes and the existing category no longer matches, the request is rejected with 400 unless a compatible categoryId is provided or categoryId is set to null. A missing transaction and another user\'s transaction both return 404 "Transaction not found". Ownership (userId) cannot be changed.',
  })
  @ApiParam({
    name: 'id',
    description: 'Transaction ID (UUID)',
    example: TRANSACTION_ID_EXAMPLE,
    format: 'uuid',
  })
  @ApiBody({ type: UpdateTransactionDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: TransactionResponseDto,
    message: 'Transaction updated successfully',
    example: { transaction: TRANSACTION_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 404, 500, {
    400: AMOUNT_VALIDATION_ERROR,
    404: {
      description:
        'Transaction not found, or category not found when categoryId is supplied',
      message: TRANSACTION_NOT_FOUND_MESSAGE,
    },
  })
  update(
    @CurrentUser('id') userId: string,
    @Param('id', parseTransactionIdPipe) id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactionsService.update(userId, id, dto);
  }

  @Delete('bulk')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage((data) => {
    const { deletedCount } = data as BulkDeleteResult;
    return `${deletedCount} transaction${deletedCount === 1 ? '' : 's'} deleted`;
  })
  @ApiOperation({
    summary: 'Delete multiple transactions atomically',
    description:
      'Deletes 1 to 100 transactions owned by the authenticated user in one atomic database transaction. If any ID is missing or belongs to another user, the request returns 404 and no transaction is deleted. Duplicate IDs are counted once. Responds with 200 and the number of deleted transactions.',
  })
  @ApiBody({ type: BulkDeleteDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: '2 transactions deleted',
    example: { deletedCount: 2 },
  })
  @ApiStandardErrors(400, 401, 404, 500, {
    400: {
      description: 'Validation failed, empty list, or limit exceeded',
      errors: [{ field: 'ids', message: 'Add at least one ID.' }],
    },
    404: {
      description:
        'One or more transactions were not found or do not belong to the authenticated user; nothing was deleted',
      message: BULK_TRANSACTION_NOT_FOUND_MESSAGE,
    },
  })
  removeBulk(@CurrentUser('id') userId: string, @Body() dto: BulkDeleteDto) {
    return this.transactionsService.removeBulk(userId, dto.ids);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ResponseMessage('Transaction deleted successfully')
  @ApiOperation({
    summary: 'Delete a transaction owned by the authenticated user',
    description:
      'Deletes only a transaction owned by the authenticated user and responds with 204 No Content and no response body. A missing transaction and another user\'s transaction both return 404 "Transaction not found".',
  })
  @ApiParam({
    name: 'id',
    description: 'Transaction ID (UUID)',
    example: TRANSACTION_ID_EXAMPLE,
    format: 'uuid',
  })
  @ApiNoContent('Transaction deleted successfully')
  @ApiStandardErrors(400, 401, 404, 500, {
    400: TRANSACTION_ID_VALIDATION_ERROR,
    404: {
      description: 'Transaction not found',
      message: TRANSACTION_NOT_FOUND_MESSAGE,
    },
  })
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', parseTransactionIdPipe) id: string,
  ) {
    return this.transactionsService.remove(userId, id);
  }
}
