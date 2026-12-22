import {
  EXPIRATION_POLICY,
  EXPIRATION_STATUS,
  STOCK_ACTION,
} from '../constants/expiration.constant.js';

import type {
  ExpirationPolicyInput,
  ExpirationPolicyResult,
} from '../interfaces/expiration.interface.js';

import {
  calculateRemainingDays,
  getCurrentVietnamDate,
} from '../utils/expiration-date.util.js';

export function evaluateExpirationPolicy({
  expiryDate,
  shelfLifeDays,
  referenceDate = getCurrentVietnamDate(),
}: ExpirationPolicyInput): ExpirationPolicyResult {
  const remainingDays = calculateRemainingDays(expiryDate, referenceDate);

  const validShelfLife =
    shelfLifeDays !== null &&
    Number.isSafeInteger(shelfLifeDays) &&
    shelfLifeDays > 0;

  const remainingPercent = validShelfLife
    ? (remainingDays / shelfLifeDays) * 100
    : null;

  const baseResult = {
    expiryDate,
    shelfLifeDays: validShelfLife ? shelfLifeDays : null,
    remainingDays,
    remainingPercent,
  };

  // Missing shelf life takes precedence even on or after the expiry date.
  if (remainingPercent === null) {
    return {
      ...baseResult,
      status: EXPIRATION_STATUS.UNKNOWN,
      requiresStockQuantity: false,
      stockAction: STOCK_ACTION.CLEAR,
    };
  }

  if (remainingDays < 0) {
    return {
      ...baseResult,
      status: EXPIRATION_STATUS.EXPIRED,
      requiresStockQuantity: true,
      stockAction: STOCK_ACTION.UPDATE,
    };
  }

  if (remainingDays === 0) {
    return {
      ...baseResult,
      status: EXPIRATION_STATUS.EXPIRES_TODAY,
      requiresStockQuantity: true,
      stockAction: STOCK_ACTION.UPDATE,
    };
  }

  if (remainingPercent <= EXPIRATION_POLICY.NEAR_EXPIRY_THRESHOLD_PERCENT) {
    return {
      ...baseResult,
      status: EXPIRATION_STATUS.NEAR_EXPIRY,
      requiresStockQuantity: true,
      stockAction: STOCK_ACTION.UPDATE,
    };
  }

  return {
    ...baseResult,
    status: EXPIRATION_STATUS.NORMAL,
    requiresStockQuantity: false,
    stockAction: STOCK_ACTION.CLEAR,
  };
}
