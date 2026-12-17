import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp, getCorsOrigins } from './../src/config/app.config.js';

describe('CORS and security headers (e2e)', () => {
  let app: INestApplication<App>;
  const allowedOrigin = 'http://localhost:5173';
  const disallowedOrigin = 'http://evil.example';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
  });

  it('parses comma-separated FRONTEND_URL origins', () => {
    const configService = {
      getOrThrow: () => 'http://localhost:5173, https://app.example.com',
    } as unknown as ConfigService;

    expect(getCorsOrigins(configService)).toEqual([
      'http://localhost:5173',
      'https://app.example.com',
    ]);
  });

  it('allows the configured frontend origin with credentials', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1')
      .set('Origin', allowedOrigin)
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow an unconfigured origin', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1')
      .set('Origin', disallowedOrigin)
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers CORS preflight requests for allowed origins', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/v1')
      .set('Origin', allowedOrigin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('sets security headers on API responses', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1').expect(200);

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['content-security-policy']).toBeDefined();
  });

  afterAll(async () => {
    await app.close();
  });
});
