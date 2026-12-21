export const EXPIRATION_STATUS = {
  NORMAL: 'NORMAL',
  NEAR_EXPIRY: 'NEAR_EXPIRY',
  EXPIRES_TODAY: 'EXPIRES_TODAY',
  EXPIRED: 'EXPIRED',
  UNKNOWN: 'UNKNOWN',
} as const;

export type ExpirationStatus =
  (typeof EXPIRATION_STATUS)[keyof typeof EXPIRATION_STATUS];

export const EXPIRATION_POLICY = {
  NEAR_EXPIRY_THRESHOLD_PERCENT: 50,
  TIME_ZONE: 'Asia/Ho_Chi_Minh',
  MILLISECONDS_PER_DAY: 86_400_000,
} as const;

export const STOCK_ACTION = {
  UPDATE: 'UPDATE',
  CLEAR: 'CLEAR',
  UNDETERMINED: 'UNDETERMINED',
} as const;

export const EXPIRATION_BATCH = {
  MAX_ITEMS: 50,
} as const;

export type StockAction = (typeof STOCK_ACTION)[keyof typeof STOCK_ACTION];

export const EXPIRATION_OUTPUT_COLUMN = {
  BARCODE: 'A',
  PRODUCT_NAME: 'B',
  EXPIRY_DATE: 'C',
  UPDATED_AT: 'H',
  STOCK_QUANTITY: 'J',
} as const;
