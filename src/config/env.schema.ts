import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    APP_NAME: z.string().trim().min(1).default('barcode-scan-be'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    API_PREFIX: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/)
      .default('api/v1'),
    OBSERVE_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    OBSERVE_APP_KEY: z.string().trim().optional(),
    OBSERVE_APP_SECRET: z.string().trim().optional(),
  })
  .superRefine((env, ctx) => {
    if (!env.OBSERVE_ENABLED) {
      return;
    }
    if (!env.OBSERVE_APP_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['OBSERVE_APP_KEY'],
        message: 'Required when OBSERVE_ENABLED=true',
      });
    }
    if (!env.OBSERVE_APP_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['OBSERVE_APP_SECRET'],
        message: 'Required when OBSERVE_ENABLED=true',
      });
    }
  });

export type Environment = z.infer<typeof envSchema>;
