import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';

import request from 'supertest';

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from 'vitest';

import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';
import { appConfig } from '../src/config/index.js';

describe('Application (e2e)', () => {
  let app: INestApplication;

  const baseUrl = `/${appConfig.apiPrefix}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

    app = moduleFixture.createNestApplication();

    setupApp(app);

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET root endpoint', () => {
    it('should return a successful response', async () => {
      const response = await request(app.getHttpServer())
        .get(baseUrl)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        data: 'Hello World!',
        timestamp: expect.any(String),
      });
    });
  });

  describe('Unknown endpoint', () => {
    it('should return a standardized 404 response', async () => {
      const path = `${baseUrl}/unknown-endpoint`;

      const response = await request(app.getHttpServer())
        .get(path)
        .expect(404);

      expect(response.body).toEqual({
        success: false,
        statusCode: 404,
        code: 'NOT_FOUND',
        message: expect.any(String),
        path,
        timestamp: expect.any(String),
      });
    });
  });
});