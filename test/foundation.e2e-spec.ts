import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  INestApplication,
  Logger,
  NotFoundException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { ResponseMessage } from '../src/common/decorators/response-message.decorator.js';
import { APP_FOUNDATION_PROVIDERS } from '../src/common/foundation.providers.js';
import { Prisma } from '../src/generated/prisma/client.js';

class TestDto {
  @IsEmail({}, { message: 'Please provide a valid email address' })
  email: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  password: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  age?: number;
}

@Controller('test')
class TestController {
  @Post()
  create(@Body() dto: TestDto) {
    return { email: dto.email };
  }

  @Post('custom')
  @HttpCode(201)
  @ResponseMessage('Account created successfully')
  custom() {
    return { id: '123' };
  }

  @Post('no-content')
  @HttpCode(204)
  noContent() {
    return undefined;
  }

  @Get('errors/not-found')
  notFound() {
    throw new NotFoundException('Category not found');
  }

  @Get('errors/unauthorized')
  unauthorized() {
    throw new UnauthorizedException('Authentication required');
  }

  @Get('errors/forbidden')
  forbidden() {
    throw new ForbiddenException(
      'You do not have permission to access this resource',
    );
  }

  @Get('errors/conflict')
  conflict() {
    throw new ConflictException('Email is already registered');
  }

  @Get('errors/bad-request')
  badRequest() {
    throw new BadRequestException('Invalid request');
  }

  @Get('errors/unexpected')
  unexpected() {
    throw new Error('Sensitive database password should never be returned');
  }

  @Get('errors/prisma-unique')
  prismaUnique() {
    throw new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`email`)',
      { code: 'P2002', clientVersion: '7.10.1' },
    );
  }

  @Get('errors/prisma-missing')
  prismaMissing() {
    throw new Prisma.PrismaClientKnownRequestError(
      'An operation failed because it depends on one or more records that were required but not found.',
      { code: 'P2025', clientVersion: '7.10.1' },
    );
  }

  @Get('errors/prisma-foreign-key')
  prismaForeignKey() {
    throw new Prisma.PrismaClientKnownRequestError(
      'Foreign key constraint failed on the field: `categoryId`',
      { code: 'P2003', clientVersion: '7.10.1' },
    );
  }
}

describe('Validation, response envelope and error handling (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture = await Test.createTestingModule({
      controllers: [TestController],
      providers: [...APP_FOUNDATION_PROVIDERS],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  describe('success responses', () => {
    it('wraps a valid DTO response in the success envelope', async () => {
      const response = await request(app.getHttpServer())
        .post('/test')
        .send({ email: 'user@example.com', password: 'password123' })
        .expect(201);

      expect(response.body).toEqual({
        success: true,
        message: 'Request completed successfully',
        data: { email: 'user@example.com' },
      });
    });

    it('accepts optional DTO properties', async () => {
      const response = await request(app.getHttpServer())
        .post('/test')
        .send({ email: 'user@example.com', password: 'password123', age: 30 })
        .expect(201);

      expect(response.body.data).toEqual({ email: 'user@example.com' });
    });

    it('supports custom success messages', async () => {
      const response = await request(app.getHttpServer())
        .post('/test/custom')
        .send({})
        .expect(201);

      expect(response.body).toEqual({
        success: true,
        message: 'Account created successfully',
        data: { id: '123' },
      });
    });

    it('returns 204 with no body and no envelope', async () => {
      const response = await request(app.getHttpServer())
        .post('/test/no-content')
        .send({})
        .expect(204);

      expect(response.text).toBe('');
    });
  });

  describe('validation responses', () => {
    it('rejects invalid DTO fields with structured field errors', async () => {
      const response = await request(app.getHttpServer())
        .post('/test')
        .send({ email: 'not-an-email', password: 'short' })
        .expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: expect.arrayContaining([
          {
            field: 'email',
            message: 'Please provide a valid email address',
          },
          {
            field: 'password',
            message: 'Password must be at least 8 characters long',
          },
        ]),
      });
      expect(response.body).not.toHaveProperty('statusCode');
      expect(response.body).not.toHaveProperty('error');
    });

    it('rejects unexpected properties instead of stripping them', async () => {
      const response = await request(app.getHttpServer())
        .post('/test')
        .send({
          email: 'user@example.com',
          password: 'password123',
          role: 'admin',
        })
        .expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'role',
            message: 'property role should not exist',
          },
        ],
      });
    });

    it('rejects missing required fields', async () => {
      const response = await request(app.getHttpServer())
        .post('/test')
        .send({})
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
      expect(response.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'email' }),
          expect.objectContaining({ field: 'password' }),
        ]),
      );
    });
  });

  describe('HTTP exception responses', () => {
    it.each([
      ['not-found', 404, 'Category not found'],
      ['unauthorized', 401, 'Authentication required'],
      ['forbidden', 403, 'You do not have permission to access this resource'],
      ['conflict', 409, 'Email is already registered'],
      ['bad-request', 400, 'Invalid request'],
    ])('formats %s errors consistently', async (path, status, message) => {
      const response = await request(app.getHttpServer())
        .get(`/test/errors/${path}`)
        .expect(status);

      expect(response.body).toEqual({ success: false, message });
    });
  });

  describe('unexpected and Prisma errors', () => {
    it('hides unexpected server errors', async () => {
      const response = await request(app.getHttpServer())
        .get('/test/errors/unexpected')
        .expect(500);

      expect(response.body).toEqual({
        success: false,
        message: 'Internal server error',
      });
      expect(response.text).not.toContain('Sensitive database password');
      expect(response.text).not.toContain('stack');
    });

    it('maps Prisma unique violations to 409 without leaking details', async () => {
      const response = await request(app.getHttpServer())
        .get('/test/errors/prisma-unique')
        .expect(409);

      expect(response.body).toEqual({
        success: false,
        message: 'Resource already exists',
      });
      expect(response.text).not.toContain('Unique constraint');
      expect(response.text).not.toContain('email');
    });

    it('maps Prisma missing records to 404', async () => {
      const response = await request(app.getHttpServer())
        .get('/test/errors/prisma-missing')
        .expect(404);

      expect(response.body).toEqual({
        success: false,
        message: 'Resource not found',
      });
    });

    it('maps Prisma foreign key failures to 400 without leaking field names', async () => {
      const response = await request(app.getHttpServer())
        .get('/test/errors/prisma-foreign-key')
        .expect(400);

      expect(response.body).toEqual({
        success: false,
        message: 'Invalid request data',
      });
      expect(response.text).not.toContain('categoryId');
    });
  });
});
