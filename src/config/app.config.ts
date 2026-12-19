import { validateEnv } from './env.validation.js';

export const env = validateEnv(process.env);

export const appConfig = {
  name: env.APP_NAME,
  port: env.PORT,
  apiPrefix: env.API_PREFIX,
  environment: env.NODE_ENV,

  isDevelopment: env.NODE_ENV === 'development',
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
} as const;
