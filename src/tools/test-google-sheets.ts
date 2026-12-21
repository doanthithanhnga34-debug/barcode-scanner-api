import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { googleSheetsConfig } from '../config/index.js';
import { GoogleSheetsModule } from '../infra/google-sheets/google-sheets.module.js';
import { GoogleSheetsService } from '../infra/google-sheets/google-sheets.service.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('TestGoogleSheets');

  const spreadsheetId = googleSheetsConfig.spreadsheets.database;

  if (!spreadsheetId) {
    throw new Error('Missing GOOGLE_DB_SPREADSHEET_ID');
  }

  const app = await NestFactory.createApplicationContext(GoogleSheetsModule);

  try {
    const googleSheetsService = app.get(GoogleSheetsService);

    const branchName = 'Quận 10';

    const startTime = performance.now();

    const result = await googleSheetsService.batchGetValues({
      spreadsheetId,
      ranges: [`'${branchName}'!D2:E`, `'${branchName}'!S2:S`],
    });

    const productRows = result[0]?.values ?? [];
    const imageRows = result[1]?.values ?? [];

    const products = productRows.map((row, index) => ({
      barcode: String(row[0] ?? '').trim(),
      name: String(row[1] ?? '').trim(),
      image: String(imageRows[index]?.[0] ?? '').trim(),
    }));

    const validProducts = products.filter(
      (product) => product.barcode.length > 0,
    );

    const duration = Math.round(performance.now() - startTime);

    logger.log(`Branch: ${branchName}`);
    logger.log(`Total rows: ${productRows.length}`);
    logger.log(`Valid products: ${validProducts.length}`);
    logger.log(`Duration: ${duration}ms`);

    console.table(
      validProducts.slice(0, 5).map((product) => ({
        barcode: product.barcode,
        name: product.name,
        hasImage: Boolean(product.image),
      })),
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error: unknown) => {
  const status =
    error !== null && typeof error === 'object' && 'code' in error
      ? String(error.code)
      : 'UNKNOWN';

  console.error(`Google Sheets connection failed: ${status}`);

  process.exitCode = 1;
});
