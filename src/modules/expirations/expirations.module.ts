import { Module } from '@nestjs/common';

import { ConcurrencyModule } from '../../infra/concurrency/concurrency.module.js';
import { GoogleSheetsModule } from '../../infra/google-sheets/google-sheets.module.js';

import { BranchesModule } from '../branches/branches.module.js';
import { ProductsModule } from '../products/products.module.js';
import { OutputIndexModule } from '../output-index/output-index.module.js';

import {
  BATCHING_OPTIONS,
  batchingSchema,
} from './config/expiration-batching.config.js';
import {
  EXPIRATION_WRITE_OPTIONS,
  expirationWriteOptions,
} from './config/expiration-write.config.js';
import { ExpirationsController } from './expirations.controller.js';
import { ExpirationsService } from './expirations.service.js';
import { ExpirationsBatchingService } from './expirations-batching.service.js';
import { ExpirationsWriteCoordinator } from './expirations-write-coordinator.service.js';
import { ExpirationsRepository } from './expirations.repository.js';

@Module({
  controllers: [ExpirationsController],
  imports: [
    BranchesModule,
    ProductsModule,
    GoogleSheetsModule,
    OutputIndexModule,
    ConcurrencyModule,
  ],

  providers: [
    ExpirationsService,
    { provide: EXPIRATION_WRITE_OPTIONS, useValue: expirationWriteOptions },
    ExpirationsRepository,
    ExpirationsWriteCoordinator,
    ExpirationsBatchingService,
    { provide: BATCHING_OPTIONS, useValue: batchingSchema.parse({}) },
  ],

  exports: [
    ExpirationsService,
    ExpirationsRepository,
    ExpirationsWriteCoordinator,
    ExpirationsBatchingService,
  ],
})
export class ExpirationsModule {}
