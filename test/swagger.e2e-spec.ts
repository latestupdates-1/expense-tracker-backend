import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { setupSwagger } from './../src/config/swagger.config.js';

describe('Swagger (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app, app.get(ConfigService));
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
      ['Auth', 'Users', 'Categories', 'Transactions', 'Dashboard'],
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
    expect(response.body.paths).toEqual({});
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
