import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';

import type { Request, Response } from 'express';

import {
  ERROR_CODE,
  type ErrorCode,
} from '../constants/error-code.constant.js';
import type {
  ApiErrorResponse,
  ParsedException,
} from '../interfaces/api-error-response.interface.js';

import { BusinessException } from '../exceptions/business.exception.js';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();

    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();

    const error = this.parseException(exception);

    const body: ApiErrorResponse = {
      success: false,
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
      ...(error.errors && { errors: error.errors }),
      path: request.originalUrl.replace(/\?.*$/, ''),
      timestamp: new Date().toISOString(),
    };

    if (error.statusCode >= 500) {
      this.logger.error(
        `${request.method} ${body.path} - ${error.code}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(error.statusCode).json(body);
  }

  private parseException(exception: unknown): ParsedException {
    if (exception instanceof BusinessException) {
      const statusCode = exception.getStatus();

      return {
        statusCode,
        code: exception.code,
        message:
          statusCode >= 500 ? 'Internal server error' : exception.message,
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();

      if (statusCode >= 500) {
        return {
          statusCode,
          code: ERROR_CODE.INTERNAL_SERVER_ERROR,
          message: 'Internal server error',
        };
      }

      const response = exception.getResponse();

      if (
        typeof response === 'object' &&
        response !== null &&
        'message' in response &&
        Array.isArray(response.message) &&
        response.message.every((item: unknown) => typeof item === 'string')
      ) {
        return {
          statusCode,
          code: ERROR_CODE.VALIDATION_ERROR,
          message: 'Validation failed',
          errors: response.message,
        };
      }

      return {
        statusCode,
        code: this.getHttpErrorCode(statusCode),
        message: exception.message,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ERROR_CODE.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    };
  }

  private getHttpErrorCode(statusCode: number): ErrorCode {
    switch (statusCode) {
      case HttpStatus.BAD_REQUEST:
        return ERROR_CODE.BAD_REQUEST;

      case HttpStatus.UNAUTHORIZED:
        return ERROR_CODE.UNAUTHORIZED;

      case HttpStatus.FORBIDDEN:
        return ERROR_CODE.FORBIDDEN;

      case HttpStatus.NOT_FOUND:
        return ERROR_CODE.NOT_FOUND;

      default:
        return statusCode >= 500
          ? ERROR_CODE.INTERNAL_SERVER_ERROR
          : ERROR_CODE.BAD_REQUEST;
    }
  }
}
