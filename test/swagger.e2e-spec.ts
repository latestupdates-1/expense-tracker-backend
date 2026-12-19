import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/config/app.config.js';

describe('Swagger (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
  });

  it('serves a valid OpenAPI document at /api/docs-json', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    expect(response.body.openapi).toMatch(/^3\./);
    expect(response.body.info).toMatchObject({
      title: 'Personal Expense Management API',
      description:
        'REST API for a multi-user Personal Expense Management System.',
      version: '1.0',
    });
    expect(response.body.tags.map((tag: { name: string }) => tag.name)).toEqual(
      [
        'Auth',
        'Users',
        'Onboarding',
        'Categories',
        'Transactions',
        'Dashboard',
        'Reports',
      ],
    );
    expect(response.body.components.securitySchemes.cookieAuth).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'access_token',
    });
    expect(response.body.components.securitySchemes).not.toHaveProperty(
      'bearer',
    );
    expect(response.body.components.schemas).toHaveProperty(
      'ApiSuccessResponseDto',
    );
    expect(response.body.components.schemas).toHaveProperty(
      'ApiErrorResponseDto',
    );
    expect(response.body.components.schemas).toHaveProperty('ApiErrorItemDto');

    const schemas = response.body.components.schemas;
    expect(schemas).toHaveProperty('RegisterDto');
    expect(schemas).toHaveProperty('RegisterResponseDto');
    expect(schemas).toHaveProperty('UserResponseDto');
    expect(schemas.RegisterDto.required).toEqual(
      expect.arrayContaining(['name', 'email', 'password']),
    );
    expect(Object.keys(schemas.RegisterDto.properties)).toEqual([
      'name',
      'email',
      'password',
    ]);
    expect(schemas.RegisterDto.properties.name).toMatchObject({
      type: 'string',
      minLength: 2,
      maxLength: 100,
    });
    expect(schemas.RegisterDto.properties.email).toMatchObject({
      type: 'string',
      format: 'email',
      maxLength: 255,
    });
    expect(schemas.RegisterDto.properties.password).toMatchObject({
      type: 'string',
      format: 'password',
      minLength: 8,
      maxLength: 128,
    });
    expect(Object.keys(schemas.UserResponseDto.properties)).toEqual([
      'id',
      'name',
      'email',
      'createdAt',
    ]);
    expect(schemas.UserResponseDto.properties).not.toHaveProperty('password');
    expect(schemas).toHaveProperty('LoginDto');
    expect(schemas).toHaveProperty('LoginResponseDto');
    expect(schemas).toHaveProperty('LoginUserResponseDto');
    expect(schemas.LoginDto.required).toEqual(
      expect.arrayContaining(['email', 'password']),
    );
    expect(schemas.LoginDto.properties.email).toMatchObject({
      type: 'string',
      format: 'email',
      maxLength: 255,
    });
    expect(schemas.LoginDto.properties.password).toMatchObject({
      type: 'string',
      format: 'password',
      maxLength: 128,
    });
    expect(Object.keys(schemas.LoginUserResponseDto.properties)).toEqual([
      'id',
      'name',
      'email',
      'currency',
      'countryCode',
      'dateFormat',
      'onboardingCompleted',
    ]);
    expect(schemas.LoginUserResponseDto.properties).not.toHaveProperty(
      'password',
    );
    expect(schemas).toHaveProperty('CurrentUserResponseDto');
    expect(schemas).toHaveProperty('CurrentUserDto');
    expect(Object.keys(schemas.CurrentUserDto.properties)).toEqual([
      'id',
      'name',
      'email',
      'currency',
      'countryCode',
      'dateFormat',
      'onboardingCompleted',
    ]);
    expect(schemas).toHaveProperty('UpdatePreferencesDto');
    expect(schemas).toHaveProperty('CompleteOnboardingDto');
    expect(schemas.CurrentUserDto.properties).not.toHaveProperty('password');
    expect(schemas.CurrentUserDto.properties).not.toHaveProperty('sub');
    expect(schemas).toHaveProperty('CreateCategoryDto');
    expect(schemas).toHaveProperty('UpdateCategoryDto');
    expect(schemas).toHaveProperty('TransactionType');
    expect(schemas.TransactionType.enum).toEqual(['INCOME', 'EXPENSE']);
    expect(Object.keys(schemas.CreateCategoryDto.properties)).toEqual([
      'name',
      'description',
      'type',
    ]);
    expect(schemas.CreateCategoryDto.required).toEqual(
      expect.arrayContaining(['name', 'type']),
    );
    expect(schemas.CreateCategoryDto.properties.name).toMatchObject({
      type: 'string',
      minLength: 2,
      maxLength: 100,
    });
    expect(schemas.CreateCategoryDto.properties.description).toMatchObject({
      type: 'string',
      maxLength: 500,
    });
    expect(Object.keys(schemas.UpdateCategoryDto.properties)).toEqual([
      'name',
      'description',
      'type',
    ]);

    expect(schemas).toHaveProperty('CreateTransactionDto');
    expect(schemas).toHaveProperty('UpdateTransactionDto');
    expect(Object.keys(schemas.CreateTransactionDto.properties)).toEqual([
      'description',
      'amount',
      'type',
      'transactionDate',
      'categoryId',
    ]);
    expect(schemas.CreateTransactionDto.required).toEqual(
      expect.arrayContaining([
        'description',
        'amount',
        'type',
        'transactionDate',
      ]),
    );
    expect(schemas.CreateTransactionDto.required).not.toContain('categoryId');
    expect(schemas.CreateTransactionDto.properties.description).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 255,
    });
    expect(schemas.CreateTransactionDto.properties.amount).toMatchObject({
      type: 'number',
      minimum: 0.01,
      maximum: 9999999999.99,
      multipleOf: 0.01,
    });
    expect(schemas.CreateTransactionDto.properties.type).toMatchObject({
      example: 'EXPENSE',
      allOf: [{ $ref: '#/components/schemas/TransactionType' }],
    });
    expect(
      schemas.CreateTransactionDto.properties.transactionDate,
    ).toMatchObject({
      type: 'string',
      format: 'date',
      example: '2026-12-17',
    });
    expect(schemas.CreateTransactionDto.properties.categoryId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });
    expect(Object.keys(schemas.UpdateTransactionDto.properties)).toEqual([
      'description',
      'amount',
      'type',
      'transactionDate',
      'categoryId',
    ]);
    expect(schemas.UpdateTransactionDto.required ?? []).toEqual([]);
    expect(schemas.UpdateTransactionDto.properties.description).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 255,
    });
    expect(schemas.UpdateTransactionDto.properties.amount).toMatchObject({
      type: 'number',
      minimum: 0.01,
      maximum: 9999999999.99,
      multipleOf: 0.01,
    });
    expect(schemas.UpdateTransactionDto.properties.type).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/TransactionType' }],
    });
    expect(
      schemas.UpdateTransactionDto.properties.transactionDate,
    ).toMatchObject({
      type: 'string',
      format: 'date',
    });
    expect(schemas.UpdateTransactionDto.properties.categoryId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });

    expect(schemas).toHaveProperty('CategoryResponseDto');
    expect(schemas).toHaveProperty('CategoryListResponseDto');
    expect(schemas).toHaveProperty('CategoryDto');
    expect(Object.keys(schemas.CategoryDto.properties)).toEqual([
      'id',
      'name',
      'description',
      'type',
      'createdAt',
      'updatedAt',
    ]);
    expect(schemas.CategoryDto.properties).not.toHaveProperty('userId');
    expect(schemas.CategoryDto.properties).not.toHaveProperty('password');

    expect(schemas).toHaveProperty('TransactionCategoryDto');
    expect(Object.keys(schemas.TransactionCategoryDto.properties)).toEqual([
      'id',
      'name',
      'type',
    ]);
    expect(schemas.TransactionCategoryDto.properties.id).toMatchObject({
      type: 'string',
      format: 'uuid',
    });
    expect(schemas).toHaveProperty('TransactionDto');
    expect(schemas.TransactionDto.properties.id).toMatchObject({
      type: 'string',
      format: 'uuid',
    });
    expect(Object.keys(schemas.TransactionDto.properties)).toEqual([
      'id',
      'description',
      'amount',
      'type',
      'transactionDate',
      'categoryId',
      'category',
      'createdAt',
      'updatedAt',
    ]);
    expect(schemas.TransactionDto.properties).not.toHaveProperty('userId');
    expect(schemas.TransactionDto.properties).not.toHaveProperty('password');
    expect(schemas.TransactionDto.properties.amount).toMatchObject({
      type: 'string',
      example: '25.50',
    });
    expect(schemas.TransactionDto.properties.type).toMatchObject({
      example: 'EXPENSE',
      allOf: [{ $ref: '#/components/schemas/TransactionType' }],
    });
    expect(schemas.TransactionDto.properties.transactionDate).toMatchObject({
      type: 'string',
      format: 'date',
      example: '2026-12-17',
    });
    expect(schemas.TransactionDto.properties.categoryId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });
    expect(schemas.TransactionDto.properties.category).toMatchObject({
      nullable: true,
      allOf: [{ $ref: '#/components/schemas/TransactionCategoryDto' }],
    });
    expect(schemas).toHaveProperty('TransactionResponseDto');
    expect(schemas.TransactionResponseDto.properties.transaction).toEqual({
      $ref: '#/components/schemas/TransactionDto',
    });
    expect(schemas).toHaveProperty('TransactionListResponseDto');
    expect(Object.keys(schemas.TransactionListResponseDto.properties)).toEqual([
      'transactions',
      'total',
      'page',
      'limit',
      'totalPages',
    ]);
    expect(schemas.TransactionListResponseDto.required).toEqual([
      'transactions',
      'total',
      'page',
      'limit',
      'totalPages',
    ]);
    expect(
      schemas.TransactionListResponseDto.properties.transactions,
    ).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/TransactionDto' },
    });

    expect(schemas).toHaveProperty('BulkCreateTransactionsDto');
    expect(Object.keys(schemas.BulkCreateTransactionsDto.properties)).toEqual([
      'transactions',
    ]);
    expect(schemas.BulkCreateTransactionsDto.required).toEqual([
      'transactions',
    ]);
    expect(
      schemas.BulkCreateTransactionsDto.properties.transactions,
    ).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/CreateTransactionDto' },
      minItems: 1,
      maxItems: 50,
    });
    expect(schemas).toHaveProperty('BulkCreateTransactionsResponseDto');
    expect(
      Object.keys(schemas.BulkCreateTransactionsResponseDto.properties),
    ).toEqual(['count', 'transactions']);
    expect(schemas.BulkCreateTransactionsResponseDto.required).toEqual([
      'count',
      'transactions',
    ]);
    expect(
      schemas.BulkCreateTransactionsResponseDto.properties.transactions,
    ).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/TransactionDto' },
    });

    expect(schemas).toHaveProperty('DashboardSummaryDto');
    expect(Object.keys(schemas.DashboardSummaryDto.properties)).toEqual([
      'totalIncome',
      'totalExpenses',
      'balance',
      'monthlyIncome',
      'monthlyExpenses',
      'monthlyBalance',
    ]);
    expect(schemas.DashboardSummaryDto.required).toEqual([
      'totalIncome',
      'totalExpenses',
      'balance',
      'monthlyIncome',
      'monthlyExpenses',
      'monthlyBalance',
    ]);
    for (const metric of [
      'totalIncome',
      'totalExpenses',
      'balance',
      'monthlyIncome',
      'monthlyExpenses',
      'monthlyBalance',
    ]) {
      expect(schemas.DashboardSummaryDto.properties[metric]).toMatchObject({
        type: 'string',
        example: expect.any(String),
      });
    }

    expect(schemas).toHaveProperty('MonthlySummaryDto');
    expect(Object.keys(schemas.MonthlySummaryDto.properties)).toEqual([
      'month',
      'year',
      'totalIncome',
      'totalExpenses',
      'balance',
    ]);
    expect(schemas.MonthlySummaryDto.required).toEqual([
      'month',
      'year',
      'totalIncome',
      'totalExpenses',
      'balance',
    ]);
    expect(schemas.MonthlySummaryDto.properties.month).toMatchObject({
      type: 'number',
      minimum: 1,
      maximum: 12,
    });
    expect(schemas.MonthlySummaryDto.properties.year).toMatchObject({
      type: 'number',
    });
    for (const metric of ['totalIncome', 'totalExpenses', 'balance']) {
      expect(schemas.MonthlySummaryDto.properties[metric]).toMatchObject({
        type: 'string',
        example: expect.any(String),
      });
    }
    expect(schemas).toHaveProperty('MonthlyReportDto');
    expect(schemas.MonthlyReportDto.required).toEqual(['months']);
    expect(schemas.MonthlyReportDto.properties.months).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/MonthlySummaryDto' },
    });

    expect(schemas).toHaveProperty('CategoryExpenseDto');
    expect(Object.keys(schemas.CategoryExpenseDto.properties)).toEqual([
      'categoryId',
      'categoryName',
      'totalAmount',
      'percentage',
    ]);
    expect(schemas.CategoryExpenseDto.required).toEqual([
      'categoryId',
      'categoryName',
      'totalAmount',
      'percentage',
    ]);
    expect(schemas.CategoryExpenseDto.properties.categoryId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });
    expect(schemas.CategoryExpenseDto.properties.categoryName).toMatchObject({
      type: 'string',
      example: 'Food',
    });
    for (const metric of ['totalAmount', 'percentage']) {
      expect(schemas.CategoryExpenseDto.properties[metric]).toMatchObject({
        type: 'string',
        example: expect.any(String),
      });
    }
    expect(schemas).toHaveProperty('CategorySpendingReportDto');
    expect(Object.keys(schemas.CategorySpendingReportDto.properties)).toEqual([
      'totalExpenses',
      'categories',
    ]);
    expect(schemas.CategorySpendingReportDto.required).toEqual([
      'totalExpenses',
      'categories',
    ]);
    expect(
      schemas.CategorySpendingReportDto.properties.totalExpenses,
    ).toMatchObject({
      type: 'string',
      example: '400.00',
    });
    expect(
      schemas.CategorySpendingReportDto.properties.categories,
    ).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/CategoryExpenseDto' },
    });

    expect(schemas).toHaveProperty('RecentTransactionsDto');
    expect(Object.keys(schemas.RecentTransactionsDto.properties)).toEqual([
      'transactions',
    ]);
    expect(schemas.RecentTransactionsDto.required).toEqual(['transactions']);
    expect(schemas.RecentTransactionsDto.properties.transactions).toMatchObject(
      {
        type: 'array',
        items: { $ref: '#/components/schemas/TransactionDto' },
      },
    );

    expect(Object.keys(response.body.paths).sort()).toEqual([
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/login',
      '/api/v1/auth/login/resend-otp',
      '/api/v1/auth/login/verify-otp',
      '/api/v1/auth/logout',
      '/api/v1/auth/me',
      '/api/v1/auth/refresh',
      '/api/v1/auth/register',
      '/api/v1/auth/reset-password',
      '/api/v1/categories',
      '/api/v1/categories/bulk',
      '/api/v1/categories/{id}',
      '/api/v1/dashboard/categories',
      '/api/v1/dashboard/monthly',
      '/api/v1/dashboard/recent',
      '/api/v1/dashboard/summary',
      '/api/v1/onboarding/complete',
      '/api/v1/reports/export',
      '/api/v1/transactions',
      '/api/v1/transactions/bulk',
      '/api/v1/transactions/{id}',
      '/api/v1/users/me/preferences',
    ]);

    const createCategory = response.body.paths['/api/v1/categories'].post;
    expect(createCategory.tags).toEqual(['Categories']);
    expect(createCategory.security).toEqual([{ cookieAuth: [] }]);
    expect(
      createCategory.requestBody.content['application/json'].schema,
    ).toEqual({ $ref: '#/components/schemas/CreateCategoryDto' });
    expect(Object.keys(createCategory.responses).sort()).toEqual([
      '201',
      '400',
      '401',
      '409',
      '500',
    ]);
    expect(
      createCategory.responses['201'].content['application/json'].example,
    ).toMatchObject({
      success: true,
      message: 'Category created successfully',
      data: {
        category: {
          name: 'Food',
          description: 'Food and grocery expenses',
          type: 'EXPENSE',
        },
      },
    });

    const listCategories = response.body.paths['/api/v1/categories'].get;
    expect(listCategories.tags).toEqual(['Categories']);
    expect(listCategories.security).toEqual([{ cookieAuth: [] }]);
    expect(Object.keys(listCategories.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '500',
    ]);
    expect(listCategories.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'type', in: 'query', required: false }),
      ]),
    );
    expect(
      listCategories.responses['200'].content['application/json'].example,
    ).toMatchObject({
      success: true,
      message: 'Categories retrieved successfully',
      data: { categories: [expect.objectContaining({ name: 'Food' })] },
    });

    const getCategory = response.body.paths['/api/v1/categories/{id}'].get;
    expect(getCategory.tags).toEqual(['Categories']);
    expect(getCategory.security).toEqual([{ cookieAuth: [] }]);
    expect(Object.keys(getCategory.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '404',
      '500',
    ]);
    expect(getCategory.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
      ]),
    );
    expect(Object.keys(getCategory.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '404',
      '500',
    ]);

    const updateCategoryOp =
      response.body.paths['/api/v1/categories/{id}'].patch;
    expect(updateCategoryOp.tags).toEqual(['Categories']);
    expect(updateCategoryOp.security).toEqual([{ cookieAuth: [] }]);
    expect(updateCategoryOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
      ]),
    );
    expect(
      updateCategoryOp.requestBody.content['application/json'].schema,
    ).toEqual({ $ref: '#/components/schemas/UpdateCategoryDto' });
    expect(Object.keys(updateCategoryOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '404',
      '409',
      '500',
    ]);
    expect(
      updateCategoryOp.responses['200'].content['application/json'].example,
    ).toMatchObject({
      success: true,
      message: 'Category updated successfully',
      data: { category: { name: 'Food', type: 'EXPENSE' } },
    });

    const deleteCategoryOp =
      response.body.paths['/api/v1/categories/{id}'].delete;
    expect(deleteCategoryOp.tags).toEqual(['Categories']);
    expect(deleteCategoryOp.security).toEqual([{ cookieAuth: [] }]);
    expect(deleteCategoryOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
      ]),
    );
    expect(deleteCategoryOp.requestBody).toBeUndefined();
    expect(Object.keys(deleteCategoryOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '404',
      '500',
    ]);
    expect(
      deleteCategoryOp.responses['200'].content['application/json'].example,
    ).toEqual({
      success: true,
      message: 'Category deleted successfully',
      data: {},
    });

    const createTransactionOp =
      response.body.paths['/api/v1/transactions'].post;
    expect(createTransactionOp.tags).toEqual(['Transactions']);
    expect(createTransactionOp.security).toEqual([{ cookieAuth: [] }]);
    expect(createTransactionOp.requestBody.required).toBe(true);
    expect(
      createTransactionOp.requestBody.content['application/json'].schema,
    ).toEqual({ $ref: '#/components/schemas/CreateTransactionDto' });
    expect(Object.keys(createTransactionOp.responses).sort()).toEqual([
      '201',
      '400',
      '401',
      '404',
      '500',
    ]);
    expect(
      createTransactionOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
      },
    });
    expect(
      createTransactionOp.responses['404'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Category not found',
      },
    });
    expect(
      createTransactionOp.responses['201'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: { $ref: '#/components/schemas/TransactionResponseDto' },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Transaction created successfully',
        data: {
          transaction: {
            id: '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
            description: 'Lunch with the team',
            amount: '25.50',
            type: 'EXPENSE',
            transactionDate: '2026-12-17',
            categoryId: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
            category: {
              id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
              name: 'Food',
              type: 'EXPENSE',
            },
          },
        },
      },
    });

    const createBulkTransactionsOp =
      response.body.paths['/api/v1/transactions/bulk'].post;
    expect(createBulkTransactionsOp.tags).toEqual(['Transactions']);
    expect(createBulkTransactionsOp.security).toEqual([{ cookieAuth: [] }]);
    expect(createBulkTransactionsOp.requestBody.required).toBe(true);
    expect(
      createBulkTransactionsOp.requestBody.content['application/json'].schema,
    ).toEqual({ $ref: '#/components/schemas/BulkCreateTransactionsDto' });
    expect(Object.keys(createBulkTransactionsOp.responses).sort()).toEqual([
      '201',
      '400',
      '401',
      '500',
    ]);
    expect(
      createBulkTransactionsOp.responses['400'].content['application/json']
        .example,
    ).toEqual({
      success: false,
      message: 'Some transactions are invalid',
      errors: [
        {
          index: 0,
          field: 'amount',
          message: 'Amount must be greater than 0',
        },
        {
          index: 2,
          field: 'categoryId',
          message: 'Category type does not match transaction type',
        },
      ],
      code: 'BULK_VALIDATION_FAILED',
    });
    expect(
      createBulkTransactionsOp.responses['201'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: {
                $ref: '#/components/schemas/BulkCreateTransactionsResponseDto',
              },
            },
          },
        ],
      },
      example: {
        success: true,
        message: '1 transaction created',
        data: {
          count: 1,
          transactions: [expect.objectContaining({ amount: '25.50' })],
        },
      },
    });

    const listTransactionsOp = response.body.paths['/api/v1/transactions'].get;
    expect(listTransactionsOp.tags).toEqual(['Transactions']);
    expect(listTransactionsOp.security).toEqual([{ cookieAuth: [] }]);
    expect(Object.keys(listTransactionsOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '500',
    ]);
    expect(
      listTransactionsOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'limit', message: 'Limit must not exceed 100' }],
      },
    });
    expect(listTransactionsOp.parameters).toHaveLength(9);
    expect(listTransactionsOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'type',
          in: 'query',
          required: false,
        }),
        expect.objectContaining({
          name: 'categoryId',
          in: 'query',
          required: false,
          schema: expect.objectContaining({ type: 'string', format: 'uuid' }),
        }),
        expect.objectContaining({
          name: 'startDate',
          in: 'query',
          required: false,
          schema: expect.objectContaining({ type: 'string', format: 'date' }),
        }),
        expect.objectContaining({
          name: 'endDate',
          in: 'query',
          required: false,
          schema: expect.objectContaining({ type: 'string', format: 'date' }),
        }),
        expect.objectContaining({
          name: 'search',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'string',
            maxLength: 255,
          }),
        }),
        expect.objectContaining({
          name: 'page',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1,
            default: 1,
          }),
        }),
        expect.objectContaining({
          name: 'limit',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1,
            maximum: 100,
            default: 20,
          }),
        }),
        expect.objectContaining({
          name: 'sortBy',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'string',
            enum: ['transactionDate', 'createdAt'],
            default: 'transactionDate',
          }),
        }),
        expect.objectContaining({
          name: 'sortOrder',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'string',
            enum: ['asc', 'desc'],
            default: 'desc',
          }),
        }),
      ]),
    );
    expect(
      listTransactionsOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: {
                $ref: '#/components/schemas/TransactionListResponseDto',
              },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Transactions retrieved successfully',
        data: {
          transactions: [
            expect.objectContaining({
              description: 'Lunch with the team',
              amount: '25.50',
              type: 'EXPENSE',
              category: expect.objectContaining({ name: 'Food' }),
            }),
          ],
          total: 1,
          page: 1,
          limit: 20,
          totalPages: 1,
        },
      },
    });

    const getTransactionOp =
      response.body.paths['/api/v1/transactions/{id}'].get;
    expect(getTransactionOp.tags).toEqual(['Transactions']);
    expect(getTransactionOp.security).toEqual([{ cookieAuth: [] }]);
    expect(getTransactionOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'id',
          in: 'path',
          required: true,
          schema: expect.objectContaining({
            type: 'string',
            format: 'uuid',
          }),
        }),
      ]),
    );
    expect(Object.keys(getTransactionOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '404',
      '500',
    ]);
    expect(
      getTransactionOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'id',
            message: 'Transaction ID must be a valid UUID',
          },
        ],
      },
    });
    expect(
      getTransactionOp.responses['404'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Transaction not found',
      },
    });
    expect(
      getTransactionOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: { $ref: '#/components/schemas/TransactionResponseDto' },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Transaction retrieved successfully',
        data: {
          transaction: expect.objectContaining({
            description: 'Lunch with the team',
            amount: '25.50',
          }),
        },
      },
    });

    const updateTransactionOp =
      response.body.paths['/api/v1/transactions/{id}'].patch;
    expect(updateTransactionOp.tags).toEqual(['Transactions']);
    expect(updateTransactionOp.security).toEqual([{ cookieAuth: [] }]);
    expect(updateTransactionOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'id',
          in: 'path',
          required: true,
          schema: expect.objectContaining({
            type: 'string',
            format: 'uuid',
          }),
        }),
      ]),
    );
    expect(updateTransactionOp.requestBody.required).toBe(true);
    expect(
      updateTransactionOp.requestBody.content['application/json'].schema,
    ).toEqual({ $ref: '#/components/schemas/UpdateTransactionDto' });
    expect(Object.keys(updateTransactionOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '404',
      '500',
    ]);
    expect(
      updateTransactionOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'amount',
            message: 'Amount must be a number with at most 2 decimal places',
          },
        ],
      },
    });
    expect(
      updateTransactionOp.responses['404'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Transaction not found',
      },
    });
    expect(
      updateTransactionOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: { $ref: '#/components/schemas/TransactionResponseDto' },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Transaction updated successfully',
        data: {
          transaction: expect.objectContaining({
            description: 'Lunch with the team',
            amount: '25.50',
          }),
        },
      },
    });

    const deleteTransactionOp =
      response.body.paths['/api/v1/transactions/{id}'].delete;
    expect(deleteTransactionOp.tags).toEqual(['Transactions']);
    expect(deleteTransactionOp.security).toEqual([{ cookieAuth: [] }]);
    expect(deleteTransactionOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'id',
          in: 'path',
          required: true,
          schema: expect.objectContaining({
            type: 'string',
            format: 'uuid',
          }),
        }),
      ]),
    );
    expect(deleteTransactionOp.requestBody).toBeUndefined();
    expect(Object.keys(deleteTransactionOp.responses).sort()).toEqual([
      '204',
      '400',
      '401',
      '404',
      '500',
    ]);
    expect(
      deleteTransactionOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'id',
            message: 'Transaction ID must be a valid UUID',
          },
        ],
      },
    });
    expect(
      deleteTransactionOp.responses['404'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Transaction not found',
      },
    });
    expect(deleteTransactionOp.responses['204']).toMatchObject({
      description: 'Transaction deleted successfully',
    });
    expect(deleteTransactionOp.responses['204'].content).toBeUndefined();

    const dashboardSummaryOp =
      response.body.paths['/api/v1/dashboard/summary'].get;
    expect(dashboardSummaryOp.tags).toEqual(['Dashboard']);
    expect(dashboardSummaryOp.security).toEqual([{ cookieAuth: [] }]);
    expect(dashboardSummaryOp.requestBody).toBeUndefined();
    expect(Object.keys(dashboardSummaryOp.responses).sort()).toEqual([
      '200',
      '401',
      '500',
    ]);
    expect(
      dashboardSummaryOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: { $ref: '#/components/schemas/DashboardSummaryDto' },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Dashboard summary retrieved successfully',
        data: {
          totalIncome: '3000.00',
          totalExpenses: '125.50',
          balance: '2874.50',
          monthlyIncome: '2500.00',
          monthlyExpenses: '25.50',
          monthlyBalance: '2474.50',
        },
      },
    });
    expect(
      dashboardSummaryOp.responses['401'].content['application/json'].example,
    ).toEqual({
      success: false,
      message: 'Authentication required',
    });

    const monthlyReportOp =
      response.body.paths['/api/v1/dashboard/monthly'].get;
    expect(monthlyReportOp.tags).toEqual(['Dashboard']);
    expect(monthlyReportOp.security).toEqual([{ cookieAuth: [] }]);
    expect(monthlyReportOp.requestBody).toBeUndefined();
    expect(Object.keys(monthlyReportOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '500',
    ]);
    expect(monthlyReportOp.parameters).toHaveLength(2);
    expect(monthlyReportOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'year',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1970,
            maximum: 2100,
          }),
        }),
        expect.objectContaining({
          name: 'months',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1,
            maximum: 12,
            default: 12,
          }),
        }),
      ]),
    );
    expect(
      monthlyReportOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'months', message: 'Months must not exceed 12' }],
      },
    });
    expect(
      monthlyReportOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: { $ref: '#/components/schemas/MonthlyReportDto' },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Monthly report retrieved successfully',
        data: {
          months: [
            {
              month: 1,
              year: 2026,
              totalIncome: '150000.00',
              totalExpenses: '90000.00',
              balance: '60000.00',
            },
            {
              month: 2,
              year: 2026,
              totalIncome: '0.00',
              totalExpenses: '0.00',
              balance: '0.00',
            },
          ],
        },
      },
    });
    expect(
      monthlyReportOp.responses['401'].content['application/json'].example,
    ).toEqual({
      success: false,
      message: 'Authentication required',
    });

    const categorySpendingOp =
      response.body.paths['/api/v1/dashboard/categories'].get;
    expect(categorySpendingOp.tags).toEqual(['Dashboard']);
    expect(categorySpendingOp.security).toEqual([{ cookieAuth: [] }]);
    expect(categorySpendingOp.requestBody).toBeUndefined();
    expect(Object.keys(categorySpendingOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '500',
    ]);
    expect(categorySpendingOp.parameters).toHaveLength(2);
    expect(categorySpendingOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'startDate',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'string',
            format: 'date',
          }),
        }),
        expect.objectContaining({
          name: 'endDate',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'string',
            format: 'date',
          }),
        }),
      ]),
    );
    expect(
      categorySpendingOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'endDate',
            message: 'Start date must not be after end date',
          },
        ],
      },
    });
    expect(
      categorySpendingOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: {
                $ref: '#/components/schemas/CategorySpendingReportDto',
              },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Category spending retrieved successfully',
        data: {
          totalExpenses: '400.00',
          categories: [
            {
              categoryId: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
              categoryName: 'Rent',
              totalAmount: '200.00',
              percentage: '50.00',
            },
            {
              categoryId: '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
              categoryName: 'Food',
              totalAmount: '120.00',
              percentage: '30.00',
            },
            {
              categoryId: null,
              categoryName: 'Uncategorized',
              totalAmount: '80.00',
              percentage: '20.00',
            },
          ],
        },
      },
    });
    expect(
      categorySpendingOp.responses['401'].content['application/json'].example,
    ).toEqual({
      success: false,
      message: 'Authentication required',
    });

    const recentTransactionsOp =
      response.body.paths['/api/v1/dashboard/recent'].get;
    expect(recentTransactionsOp.tags).toEqual(['Dashboard']);
    expect(recentTransactionsOp.security).toEqual([{ cookieAuth: [] }]);
    expect(recentTransactionsOp.requestBody).toBeUndefined();
    expect(Object.keys(recentTransactionsOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '500',
    ]);
    expect(recentTransactionsOp.parameters).toHaveLength(2);
    expect(recentTransactionsOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'limit',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1,
            maximum: 20,
            default: 5,
          }),
        }),
        expect.objectContaining({
          name: 'type',
          in: 'query',
          required: false,
        }),
      ]),
    );
    expect(
      recentTransactionsOp.responses['400'].content['application/json'],
    ).toMatchObject({
      example: {
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'limit', message: 'Limit must not exceed 20' }],
      },
    });
    expect(
      recentTransactionsOp.responses['200'].content['application/json'],
    ).toMatchObject({
      schema: {
        allOf: [
          { $ref: '#/components/schemas/ApiSuccessResponseDto' },
          {
            type: 'object',
            properties: {
              data: { $ref: '#/components/schemas/RecentTransactionsDto' },
            },
          },
        ],
      },
      example: {
        success: true,
        message: 'Recent transactions retrieved successfully',
        data: {
          transactions: [
            {
              id: '8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d',
              description: 'Lunch with the team',
              amount: '25.50',
              type: 'EXPENSE',
              transactionDate: '2026-12-17',
              categoryId: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
              category: {
                id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
                name: 'Food',
                type: 'EXPENSE',
              },
              createdAt: '2026-12-17T12:00:00.000Z',
              updatedAt: '2026-12-17T12:00:00.000Z',
            },
            {
              id: '9c3e5d7f-2a4b-4c6d-8e9f-3b5d7f9a1c2e',
              description: 'Freelance payment',
              amount: '500.00',
              type: 'INCOME',
              transactionDate: '2026-12-16',
              categoryId: null,
              category: null,
              createdAt: '2026-12-16T09:00:00.000Z',
              updatedAt: '2026-12-16T09:00:00.000Z',
            },
          ],
        },
      },
    });
    expect(
      recentTransactionsOp.responses['401'].content['application/json'].example,
    ).toEqual({
      success: false,
      message: 'Authentication required',
    });

    const reportExportOp =
      response.body.paths['/api/v1/reports/export'].get;
    expect(reportExportOp.tags).toEqual(['Reports']);
    expect(reportExportOp.security).toEqual([{ cookieAuth: [] }]);
    expect(reportExportOp.requestBody).toBeUndefined();
    expect(Object.keys(reportExportOp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '422',
      '429',
      '500',
    ]);
    expect(reportExportOp.parameters).toHaveLength(8);
    expect(reportExportOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'type',
          in: 'query',
          required: true,
          schema: expect.objectContaining({
            enum: ['monthly', 'yearly'],
          }),
        }),
        expect.objectContaining({
          name: 'year',
          in: 'query',
          required: true,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1970,
            maximum: 2100,
          }),
        }),
        expect.objectContaining({
          name: 'month',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'number',
            minimum: 1,
            maximum: 12,
          }),
        }),
        expect.objectContaining({
          name: 'format',
          in: 'query',
          required: true,
          schema: expect.objectContaining({ enum: ['pdf', 'csv'] }),
        }),
        expect.objectContaining({
          name: 'kind',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            enum: ['transactions', 'summary', 'categories'],
          }),
        }),
        expect.objectContaining({
          name: 'includeTransactions',
          in: 'query',
          required: false,
        }),
        expect.objectContaining({
          name: 'currency',
          in: 'query',
          required: false,
        }),
        expect.objectContaining({
          name: 'tz',
          in: 'query',
          required: false,
        }),
      ]),
    );
    expect(
      reportExportOp.responses['200'].content['application/pdf'],
    ).toMatchObject({
      schema: { type: 'string', format: 'binary' },
    });
    expect(reportExportOp.responses['200'].content['text/csv']).toBeDefined();
    expect(reportExportOp.responses['200'].headers).toEqual(
      expect.objectContaining({
        'Content-Disposition': expect.anything(),
        'Cache-Control': expect.anything(),
        'X-Content-Type-Options': expect.anything(),
      }),
    );
    expect(
      reportExportOp.responses['422'].content['application/json'].example,
    ).toEqual({
      success: false,
      message: 'No transactions in this period.',
      code: 'NO_DATA',
    });
    expect(
      reportExportOp.responses['429'].content['application/json'].example,
    ).toEqual({
      success: false,
      message:
        'Too many concurrent exports. Wait for an existing export to finish and try again.',
      code: 'TOO_MANY_CONCURRENT_EXPORTS',
    });

    const logout = response.body.paths['/api/v1/auth/logout'].post;
    expect(logout.tags).toEqual(['Auth']);
    expect(logout.security).toBeUndefined();
    expect(logout.requestBody).toBeUndefined();
    expect(Object.keys(logout.responses).sort()).toEqual(['200', '403', '500']);
    expect(logout.responses['200'].content['application/json'].example).toEqual(
      {
        success: true,
        message: 'Logged out successfully',
        data: {},
      },
    );

    const me = response.body.paths['/api/v1/auth/me'].get;
    expect(me.tags).toEqual(['Auth']);
    expect(me.security).toEqual([{ cookieAuth: [] }]);
    expect(Object.keys(me.responses).sort()).toEqual(['200', '401', '500']);
    expect(me.responses['200'].content['application/json'].example).toEqual({
      success: true,
      message: 'Authenticated user retrieved successfully',
      data: {
        user: {
          id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
          name: 'Ngabo Oreste',
          email: 'oreste@example.com',
          currency: 'RWF',
          countryCode: 'RW',
          dateFormat: 'DD_MM_YYYY',
          onboardingCompleted: true,
        },
      },
    });
    expect(me.responses['401'].content['application/json'].example).toEqual({
      success: false,
      message: 'Authentication required',
    });
    const login = response.body.paths['/api/v1/auth/login'].post;
    expect(login.tags).toEqual(['Auth']);
    expect(login.security).toBeUndefined();
    expect(login.requestBody.content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/LoginDto',
    });
    expect(Object.keys(login.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '429',
      '500',
      '503',
    ]);
    expect(
      login.responses['200'].content['application/json'].example,
    ).toMatchObject({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          name: 'Ngabo Oreste',
          email: 'oreste@example.com',
        },
      },
    });
    expect(login.responses['401'].content['application/json'].example).toEqual({
      success: false,
      message: 'Invalid email or password',
    });

    const verifyOtp =
      response.body.paths['/api/v1/auth/login/verify-otp'].post;
    expect(verifyOtp.tags).toEqual(['Auth']);
    expect(verifyOtp.security).toBeUndefined();
    expect(verifyOtp.requestBody.content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/VerifyOtpDto',
    });
    expect(Object.keys(verifyOtp.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '429',
      '500',
    ]);

    const resendOtp = response.body.paths['/api/v1/auth/login/resend-otp'].post;
    expect(resendOtp.tags).toEqual(['Auth']);
    expect(Object.keys(resendOtp.responses).sort()).toEqual([
      '200',
      '401',
      '429',
      '500',
      '503',
    ]);

    const forgotPassword =
      response.body.paths['/api/v1/auth/forgot-password'].post;
    expect(forgotPassword.requestBody.content['application/json'].schema).toEqual(
      { $ref: '#/components/schemas/ForgotPasswordDto' },
    );
    expect(Object.keys(forgotPassword.responses).sort()).toEqual([
      '200',
      '400',
      '429',
      '500',
    ]);

    const resetPassword =
      response.body.paths['/api/v1/auth/reset-password'].post;
    expect(resetPassword.requestBody.content['application/json'].schema).toEqual(
      { $ref: '#/components/schemas/ResetPasswordDto' },
    );
    expect(Object.keys(resetPassword.responses).sort()).toEqual([
      '200',
      '400',
      '429',
      '500',
    ]);

    const register = response.body.paths['/api/v1/auth/register'].post;
    expect(register.tags).toEqual(['Auth']);
    expect(register.security).toBeUndefined();
    expect(register.requestBody.content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/RegisterDto',
    });
    expect(Object.keys(register.responses).sort()).toEqual([
      '201',
      '400',
      '409',
      '500',
    ]);
    expect(
      register.responses['201'].content['application/json'].example,
    ).toMatchObject({
      success: true,
      message: 'Account created successfully',
      data: {
        user: {
          name: 'Ngabo Oreste',
          email: 'oreste@example.com',
        },
      },
    });
    expect(response.text).not.toMatch(
      /DATABASE_URL|postgresql:\/\/|JWT_SECRET/,
    );
  });

  it('serves Swagger UI at /api/docs', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs')
      .expect(200);

    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('Personal Expense Management API Docs');
  });

  afterAll(async () => {
    await app.close();
  });
});
