import type { INestApplication } from '@nestjs/common';

import { appConfig } from './config/index.js';

export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix(appConfig.apiPrefix);
}
