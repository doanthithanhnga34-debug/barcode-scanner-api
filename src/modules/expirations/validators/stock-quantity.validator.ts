import { HttpStatus } from '@nestjs/common';

import { ERROR_CODE } from '../../../common/constants/error-code.constant.js';

import { BusinessException } from '../../../common/exceptions/business.exception.js';

import { STOCK_ACTION } from '../constants/expiration.constant.js';

import type { ExpirationPolicyResult } from '../interfaces/expiration.interface.js';

export function validateStockQuantity(
  policy: ExpirationPolicyResult,
  stockQuantity: number | null,
): number | null {
  if (policy.stockAction === STOCK_ACTION.UNDETERMINED) {
    throw new BusinessException(
      ERROR_CODE.SHELF_LIFE_UNDETERMINED,
      'Product shelf life is undetermined',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  if (policy.stockAction === STOCK_ACTION.CLEAR) {
    return null;
  }

  if (stockQuantity === null) {
    throw new BusinessException(
      ERROR_CODE.STOCK_QUANTITY_REQUIRED,
      'Stock quantity is required for this product',
      HttpStatus.BAD_REQUEST,
    );
  }

  if (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0) {
    throw new BusinessException(
      ERROR_CODE.INVALID_STOCK_QUANTITY,
      'Stock quantity must be a non-negative integer',
      HttpStatus.BAD_REQUEST,
    );
  }

  return stockQuantity;
}
