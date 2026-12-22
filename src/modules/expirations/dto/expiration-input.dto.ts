import { z } from 'zod';
import { ERROR_CODE } from '../../../common/constants/error-code.constant.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { expirationItemSchema } from './batch-expiration.dto.js';

export const previewSchema = expirationItemSchema
  .pick({ barcode: true, expiryDate: true })
  .extend({ branchId: z.string().trim().min(1) });
export const saveSchema = previewSchema.extend({
  stockQuantity: expirationItemSchema.shape.stockQuantity.optional(),
});
export type PreviewExpirationInput = z.infer<typeof previewSchema>;
export type SaveExpirationInput = z.infer<typeof saveSchema>;

export function parseExpirationInput<T>(
  schema: z.ZodType<T>,
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  switch (parsed.error.issues[0]?.path[0]) {
    case 'barcode':
      throw new BusinessException(
        ERROR_CODE.INVALID_BARCODE,
        'Invalid barcode',
      );
    case 'expiryDate':
      throw new BusinessException(
        ERROR_CODE.INVALID_EXPIRY_DATE,
        'Invalid expiry date',
      );
    case 'stockQuantity':
      throw new BusinessException(
        ERROR_CODE.INVALID_STOCK_QUANTITY,
        'Invalid stock quantity',
      );
    default:
      throw new BusinessException(
        ERROR_CODE.VALIDATION_ERROR,
        'Invalid expiration input',
      );
  }
}
