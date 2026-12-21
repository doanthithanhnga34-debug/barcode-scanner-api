import { Module } from '@nestjs/common';

import { GoogleSheetsModule } from '../../infra/google-sheets/google-sheets.module.js';

import { OutputIndexModule } from '../output-index/output-index.module.js';

import { ExpirationsRepository } from './expirations.repository.js';

@Module({
  imports: [GoogleSheetsModule, OutputIndexModule],

  providers: [ExpirationsRepository],

  exports: [ExpirationsRepository],
})
export class ExpirationsModule {}
