import { Module } from '@nestjs/common';

import { CacheModule } from '../../infra/cache/cache.module.js';

import { GoogleSheetsModule } from '../../infra/google-sheets/google-sheets.module.js';

import { BranchesModule } from '../branches/branches.module.js';

import { OutputIndexModule } from '../output-index/output-index.module.js';

import { ProductsController } from './products.controller.js';

import { ProductsRepository } from './products.repository.js';

import { ProductsService } from './products.service.js';

@Module({
  imports: [BranchesModule, GoogleSheetsModule, CacheModule, OutputIndexModule],

  controllers: [ProductsController],

  providers: [ProductsService, ProductsRepository],

  exports: [ProductsService],
})
export class ProductsModule {}
