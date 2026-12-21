import { Module } from '@nestjs/common';

import { googleSheetsProvider } from './google-sheets.provider.js';
import { GoogleSheetsService } from './google-sheets.service.js';

@Module({
  providers: [googleSheetsProvider, GoogleSheetsService],
  exports: [GoogleSheetsService],
})
export class GoogleSheetsModule {}
