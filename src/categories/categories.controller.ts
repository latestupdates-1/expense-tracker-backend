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
import { BulkDeleteDto } from '../common/dto/bulk-delete.dto.js';
import { ResponseMessage } from '../common/decorators/response-message.decorator.js';
import {
  ApiStandardErrors,
  ApiSuccessResponse,
} from '../common/swagger/api-responses.js';
import { SWAGGER_COOKIE_AUTH } from '../config/swagger.config.js';
import { TransactionType } from '../generated/prisma/client.js';
import {
  BULK_CATEGORY_NOT_FOUND_MESSAGE,
  CategoriesService,
  type BulkDeleteResult,
} from './categories.service.js';
import {
  CategoryListResponseDto,
  CategoryResponseDto,
} from './dto/category-response.dto.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { FindCategoriesQueryDto } from './dto/find-categories-query.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

const CATEGORY_ID_EXAMPLE = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';

const CATEGORY_EXAMPLE = {
  id: CATEGORY_ID_EXAMPLE,
  name: 'Food',
  description: 'Food and grocery expenses',
  type: TransactionType.EXPENSE,
  createdAt: '2026-12-17T12:00:00.000Z',
  updatedAt: '2026-12-17T12:00:00.000Z',
};

const parseCategoryIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException({
      message: 'Validation failed',
      errors: [{ field: 'id', message: 'Category ID must be a valid UUID' }],
    }),
});

@ApiTags('Categories')
@ApiCookieAuth(SWAGGER_COOKIE_AUTH)
@UseGuards(JwtAuthGuard)
@Controller('categories')
export class CategoriesController {
  constructor(protected readonly categoriesService: CategoriesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Category created successfully')
  @ApiOperation({ summary: 'Create a category for the authenticated user' })
  @ApiBody({ type: CreateCategoryDto })
  @ApiSuccessResponse({
    status: HttpStatus.CREATED,
    type: CategoryResponseDto,
    message: 'Category created successfully',
    example: { category: CATEGORY_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 409, 500)
  create(@CurrentUser('id') userId: string, @Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(userId, dto);
  }

  @Get()
  @ResponseMessage('Categories retrieved successfully')
  @ApiOperation({
    summary: "List the authenticated user's categories",
    description:
      'Returns only categories owned by the authenticated user, ordered alphabetically by name. Optionally filter by type.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CategoryListResponseDto,
    message: 'Categories retrieved successfully',
    example: { categories: [CATEGORY_EXAMPLE] },
  })
  @ApiStandardErrors(400, 401, 500)
  findAll(
    @CurrentUser('id') userId: string,
    @Query() query: FindCategoriesQueryDto,
  ) {
    return this.categoriesService.findAll(userId, query);
  }

  @Get(':id')
  @ResponseMessage('Category retrieved successfully')
  @ApiOperation({ summary: 'Retrieve one category owned by the user' })
  @ApiParam({
    name: 'id',
    description: 'Category ID (UUID)',
    example: CATEGORY_ID_EXAMPLE,
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CategoryResponseDto,
    message: 'Category retrieved successfully',
    example: { category: CATEGORY_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 404, 500)
  findOne(
    @CurrentUser('id') userId: string,
    @Param('id', parseCategoryIdPipe) id: string,
  ) {
    return this.categoriesService.findOne(userId, id);
  }

  @Patch(':id')
  @ResponseMessage('Category updated successfully')
  @ApiOperation({
    summary: 'Update a category owned by the user',
    description:
      'Updates the supplied fields only. Returns 409 if another category of the same user already has the resulting name and type, or if the type is changed while transactions reference the category. Ownership cannot be changed.',
  })
  @ApiParam({
    name: 'id',
    description: 'Category ID (UUID)',
    example: CATEGORY_ID_EXAMPLE,
  })
  @ApiBody({ type: UpdateCategoryDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CategoryResponseDto,
    message: 'Category updated successfully',
    example: { category: CATEGORY_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 404, 409, 500)
  update(
    @CurrentUser('id') userId: string,
    @Param('id', parseCategoryIdPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(userId, id, dto);
  }

  @Delete('bulk')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage((data) => {
    const { deletedCount } = data as BulkDeleteResult;
    return `${deletedCount} ${deletedCount === 1 ? 'category' : 'categories'} deleted`;
  })
  @ApiOperation({
    summary: 'Delete multiple categories atomically',
    description:
      'Deletes 1 to 100 categories owned by the authenticated user in one atomic database transaction. Linked transactions are preserved and become uncategorized. If any ID is missing or belongs to another user, the request returns 404 and no category is deleted. Duplicate IDs are counted once. Responds with 200 and the number of deleted categories.',
  })
  @ApiBody({ type: BulkDeleteDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: '2 categories deleted',
    example: { deletedCount: 2 },
  })
  @ApiStandardErrors(400, 401, 404, 500, {
    400: {
      description: 'Validation failed, empty list, or limit exceeded',
      errors: [{ field: 'ids', message: 'Add at least one ID.' }],
    },
    404: {
      description:
        'One or more categories were not found or do not belong to the authenticated user; nothing was deleted',
      message: BULK_CATEGORY_NOT_FOUND_MESSAGE,
    },
  })
  removeBulk(@CurrentUser('id') userId: string, @Body() dto: BulkDeleteDto) {
    return this.categoriesService.removeBulk(userId, dto.ids);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Category deleted successfully')
  @ApiOperation({
    summary: 'Delete a category owned by the user',
    description:
      'Deletes only the authenticated user category. Linked transactions are preserved: their categoryId is set to null by the database foreign key while userId and type stay unchanged.',
  })
  @ApiParam({
    name: 'id',
    description: 'Category ID (UUID)',
    example: CATEGORY_ID_EXAMPLE,
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: 'Category deleted successfully',
    example: {},
  })
  @ApiStandardErrors(400, 401, 404, 500)
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', parseCategoryIdPipe) id: string,
  ) {
    return this.categoriesService.remove(userId, id);
  }
}
