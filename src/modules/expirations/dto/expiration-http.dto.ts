import { z } from 'zod';
import { previewSchema, saveSchema } from './expiration-input.dto.js';
export const branchIdSchema = z
  .string()
  .regex(/^[0-9]{6}$/, 'Invalid branch ID');
export const previewBodySchema = previewSchema
  .omit({ branchId: true })
  .strict();
export const saveBodySchema = previewBodySchema.extend({
  stockQuantity: saveSchema.shape.stockQuantity.unwrap().unwrap().optional(),
});
export type PreviewBody = z.infer<typeof previewBodySchema>;
export type SaveBody = z.infer<typeof saveBodySchema>;
