import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { appConfig, env } from './config/index.js';

export const { ObserveModule, ObserveInstrument } =
  createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      cache: true,
      load: [
        () => ({
          app: appConfig,
        }),
      ],
    }),

    ...(env.OBSERVE_ENABLED
      ? [
          ObserveModule.forRoot({
            appKey: env.OBSERVE_APP_KEY!,
            appSecret: env.OBSERVE_APP_SECRET!,
            serviceId: appConfig.name,
          }),
        ]
      : []),
  ],

  controllers: [AppController],

  providers: [AppService],
})
export class AppModule {}