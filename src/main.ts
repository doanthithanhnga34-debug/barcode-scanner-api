import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule, ObserveInstrument } from './app.module.js';
import { appConfig, env } from './config/index.js';
import { setupApp } from './setup-app.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(
    AppModule,
    env.OBSERVE_ENABLED
      ? { instrument: ObserveInstrument }
      : {},
  );

  setupApp(app);

  app.enableShutdownHooks();

  await app.listen(appConfig.port, '0.0.0.0');

  logger.log(`Application: ${appConfig.name}`);
  logger.log(`Environment: ${appConfig.environment}`);
  logger.log(`Port: ${appConfig.port}`);
  logger.log(`API prefix: /${appConfig.apiPrefix}`);
  logger.log(`Observe enabled: ${env.OBSERVE_ENABLED}`);
}

await bootstrap();