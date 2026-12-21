import { Module } from '@nestjs/common';

import { BranchesModule } from '../branches/branches.module.js';

import { ProductsController } from './products.controller.js';

import { ProductsRepository } from './products.repository.js';

import { ProductsService } from './products.service.js';
import { GoogleSheetsModule } from '../../infra/google-sheets/google-sheets.module.js';
import { CacheModule } from '../../infra/cache/cache.module.js';

@Module({
  imports: [BranchesModule, GoogleSheetsModule, CacheModule],

  controllers: [ProductsController],

  providers: [ProductsService, ProductsRepository],

  exports: [ProductsService],
})
export class ProductsModule {}
