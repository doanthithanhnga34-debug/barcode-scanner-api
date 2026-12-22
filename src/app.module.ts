import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { appConfig, env, googleSheetsConfig } from './config/index.js';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';

import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { GoogleSheetsModule } from './infra/google-sheets/google-sheets.module.js';
import { BranchesModule } from './modules/branches/branches.module.js';
import { ExpirationsModule } from './modules/expirations/expirations.module.js';
import { ProductsModule } from './modules/products/products.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      cache: true,
      load: [
        () => ({
          app: appConfig,
          googleSheets: googleSheetsConfig,
        }),
      ],
    }),
    GoogleSheetsModule,
    BranchesModule,
    ExpirationsModule,
    ProductsModule,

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

  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
  ],
})
export class AppModule {}
