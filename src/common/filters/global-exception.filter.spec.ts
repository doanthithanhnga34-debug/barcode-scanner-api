import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
  type ArgumentsHost,
} from '@nestjs/common';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ERROR_CODE } from '../constants/error-code.constant.js';

import { GlobalExceptionFilter } from './global-exception.filter.js';
import { BusinessException } from '../exceptions/business.exception.js';

function createMockHost() {
  const request = {
    method: 'GET',
    originalUrl: '/api/v1/products?page=2',
  };

  const response = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return {
    host,
    request,
    response,
  };
}
describe('GlobalExceptionFilter', () => {
  let filter: GlobalExceptionFilter;

  beforeEach(() => {
    filter = new GlobalExceptionFilter();

    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('HttpException', () => {
    it.each([
      {
        exception: new BadRequestException('Bad request'),
        statusCode: 400,
        code: ERROR_CODE.BAD_REQUEST,
      },
      {
        exception: new UnauthorizedException('Unauthorized'),
        statusCode: 401,
        code: ERROR_CODE.UNAUTHORIZED,
      },
      {
        exception: new ForbiddenException('Forbidden'),
        statusCode: 403,
        code: ERROR_CODE.FORBIDDEN,
      },
      {
        exception: new NotFoundException('Not found'),
        statusCode: 404,
        code: ERROR_CODE.NOT_FOUND,
      },
    ])(
      'should handle HTTP $statusCode correctly',
      ({ exception, statusCode, code }) => {
        const { host, response } = createMockHost();

        filter.catch(exception, host);

        expect(response.status).toHaveBeenCalledWith(statusCode);

        expect(response.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            statusCode,
            code,
            message: exception.message,
          }),
        );
      },
    );
  });
  describe('Validation Error', () => {
    it('should return validation error messages', () => {
      const { host, response } = createMockHost();

      const errors = ['Barcode is required', 'Expiry date is invalid'];

      const exception = new BadRequestException({
        message: errors,
      });

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(400);

      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: 400,
          code: ERROR_CODE.VALIDATION_ERROR,
          message: 'Validation failed',
          errors,
        }),
      );
    });
  });
  describe('Unknown Exception', () => {
    it.each([
      {
        name: 'Error object',
        exception: new Error('Database connection failed'),
      },
      {
        name: 'string',
        exception: 'Unexpected error',
      },
      {
        name: 'null',
        exception: null,
      },
    ])('should handle $name as internal server error', ({ exception }) => {
      const { host, response } = createMockHost();

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(500);

      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: 500,
          code: ERROR_CODE.INTERNAL_SERVER_ERROR,
          message: 'Internal server error',
        }),
      );
    });
  });
  describe('BusinessException', () => {
    it('should return product not found error', () => {
      const { host, response } = createMockHost();

      const exception = new BusinessException(
        ERROR_CODE.PRODUCT_NOT_FOUND,
        'Product not found',
        HttpStatus.NOT_FOUND,
      );

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(404);

      expect(response.json).toHaveBeenCalledWith({
        success: false,
        statusCode: 404,
        code: ERROR_CODE.PRODUCT_NOT_FOUND,
        message: 'Product not found',
        path: '/api/v1/products',
        timestamp: expect.any(String),
      });
    });

    it('should return invalid expiry date error', () => {
      const { host, response } = createMockHost();

      const exception = new BusinessException(
        ERROR_CODE.INVALID_EXPIRY_DATE,
        'Invalid expiration date',
      );

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(400);

      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: 400,
          code: ERROR_CODE.INVALID_EXPIRY_DATE,
          message: 'Invalid expiration date',
        }),
      );
    });
  });
  describe('Internal Server Error', () => {
    it('should hide internal error details', () => {
      const { host, response } = createMockHost();

      const exception = new InternalServerErrorException(
        'Failed to connect to internal database',
      );

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(500);

      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: 500,
          code: ERROR_CODE.INTERNAL_SERVER_ERROR,
          message: 'Internal server error',
        }),
      );
    });

    it('should preserve business error code and hide internal details', () => {
      const { host, response } = createMockHost();

      const exception = new BusinessException(
        ERROR_CODE.GOOGLE_SHEETS_UNAVAILABLE,
        'Internal spreadsheet connection failed',
        HttpStatus.SERVICE_UNAVAILABLE,
      );

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(503);

      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: 503,
          code: ERROR_CODE.GOOGLE_SHEETS_UNAVAILABLE,
          message: 'Internal server error',
        }),
      );
    });

    it('should hide internal error arrays', () => {
      const { host, response } = createMockHost();

      const exception = new InternalServerErrorException({
        message: [
          'Internal connection failed',
          'Database configuration invalid',
        ],
      });

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(500);

      expect(response.json).toHaveBeenCalledWith({
        success: false,
        statusCode: 500,
        code: ERROR_CODE.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
        path: '/api/v1/products',
        timestamp: expect.any(String),
      });
    });
  });
});
