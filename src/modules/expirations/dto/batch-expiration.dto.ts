import { z } from 'zod';

import { EXPIRATION_BATCH } from '../constants/expiration.constant.js';

export const expirationItemSchema = z.object({
  requestId: z.uuid(),

  barcode: z.string().trim().min(1, 'Barcode is required'),

  expiryDate: z.iso.date(),

  stockQuantity: z.number().int().nonnegative().nullable(),

  scannedAt: z.iso.datetime({
    offset: true,
  }),
});

export const batchExpirationSchema = z
  .object({
    items: z
      .array(expirationItemSchema)
      .min(1, 'At least one item is required')
      .max(
        EXPIRATION_BATCH.MAX_ITEMS,
        `Maximum ${EXPIRATION_BATCH.MAX_ITEMS} items per batch`,
      ),
  })
  .superRefine((data, ctx) => {
    const requestIds = new Set<string>();

    data.items.forEach((item, index) => {
      if (requestIds.has(item.requestId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'requestId'],
          message: 'Duplicate request ID',
        });

        return;
      }

      requestIds.add(item.requestId);
    });
  });

export type ExpirationItemDto = z.infer<typeof expirationItemSchema>;

export type BatchExpirationDto = z.infer<typeof batchExpirationSchema>;
