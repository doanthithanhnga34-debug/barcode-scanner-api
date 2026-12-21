import { Module } from '@nestjs/common';

import { CacheModule } from '../../infra/cache/cache.module.js';

import { GoogleSheetsModule } from '../../infra/google-sheets/google-sheets.module.js';

import { OutputIndexRepository } from './output-index.repository.js';

import { OutputIndexService } from './output-index.service.js';

@Module({
  imports: [GoogleSheetsModule, CacheModule],

  providers: [OutputIndexRepository, OutputIndexService],

  exports: [OutputIndexService],
})
export class OutputIndexModule {}
