import type { CallHandler, ExecutionContext } from '@nestjs/common';

import { firstValueFrom, of, throwError } from 'rxjs';

import { describe, expect, it, vi } from 'vitest';

import { ResponseInterceptor } from './response.interceptor.js';

function createMockCallHandler<T>(data: T): CallHandler<T> {
  return {
    handle: vi.fn(() => of(data)),
  };
}

describe('ResponseInterceptor', () => {
  const context = {} as ExecutionContext;

  describe('Response transformation', () => {
    it.each([
      {
        name: 'object',
        data: {
          barcode: '8936145431343',
          name: 'Bạch tuộc cay 250g',
        },
      },
      {
        name: 'array',
        data: [
          { id: 1, name: 'Product A' },
          { id: 2, name: 'Product B' },
        ],
      },
      {
        name: 'string',
        data: 'Hello World!',
      },
      {
        name: 'number',
        data: 100,
      },
      {
        name: 'boolean',
        data: false,
      },
      {
        name: 'null',
        data: null,
      },
    ])('should transform $name into a success response', async ({ data }) => {
      const interceptor = new ResponseInterceptor<typeof data>();

      const next = createMockCallHandler(data);

      const result = await firstValueFrom(interceptor.intercept(context, next));

      expect(result).toEqual({
        success: true,
        data,
        timestamp: expect.any(String),
      });

      expect(next.handle).toHaveBeenCalledTimes(1);
    });
  });

  describe('Timestamp', () => {
    it('should return a valid ISO timestamp', async () => {
      const interceptor = new ResponseInterceptor<string>();

      const next = createMockCallHandler('Hello World!');

      const result = await firstValueFrom(interceptor.intercept(context, next));

      expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp);
    });
  });

  describe('Exception handling', () => {
    it('should propagate exceptions without transforming them', async () => {
      const interceptor = new ResponseInterceptor<unknown>();

      const error = new Error('Something went wrong');

      const next: CallHandler<unknown> = {
        handle: vi.fn(() => throwError(() => error)),
      };

      await expect(
        firstValueFrom(interceptor.intercept(context, next)),
      ).rejects.toBe(error);
    });
  });
});
