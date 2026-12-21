export const PRODUCT_CACHE = {
  PREFIX: 'products',
  TTL_MS: 5 * 60 * 1000,
} as const;

export const PRODUCT_DB_RANGE = {
  PRODUCT_INFO: 'D2:E',
  PRODUCT_IMAGE: 'S2:S',
} as const;
