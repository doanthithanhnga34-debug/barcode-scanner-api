export const OUTPUT_INDEX_CACHE = {
  PREFIX: 'output-index',
  TTL_MS: 5 * 60 * 1000,
} as const;

export const OUTPUT_INDEX_RANGE = {
  BARCODE: 'A2:A',
  SHELF_LIFE: 'D2:D',
  FIRST_DATA_ROW: 2,
} as const;
