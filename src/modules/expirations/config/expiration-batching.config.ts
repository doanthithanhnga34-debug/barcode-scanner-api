import { z } from 'zod';
import { EXPIRATION_BATCH } from '../constants/expiration.constant.js';

export const BATCHING_OPTIONS = Symbol('BATCHING_OPTIONS');

const positive = z.number().int().positive();
const timer = positive.max(2_147_483_647);

export const batchingSchema = z
  .object({
    batchWindowMs: timer.default(500),
    maxBatchSize: positive
      .max(EXPIRATION_BATCH.MAX_ITEMS)
      .default(EXPIRATION_BATCH.MAX_ITEMS),
    maxPendingItemsPerKey: positive.default(500),
    maxPendingItemsTotal: positive.default(2000),
    shutdownTimeoutMs: timer.default(10000),
  })
  .refine(
    (options) => options.maxPendingItemsPerKey <= options.maxPendingItemsTotal,
    'Per-key capacity exceeds total capacity',
  );

export type BatchingOptions = z.output<typeof batchingSchema>;
