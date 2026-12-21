import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { googleSheetsConfig } from '../config/index.js';
import { GoogleSheetsModule } from '../infra/google-sheets/google-sheets.module.js';
import { GoogleSheetsService } from '../infra/google-sheets/google-sheets.service.js';
import {
  toGoogleSheetsDateSerial,
  toGoogleSheetsDateTimeSerial,
} from '../infra/google-sheets/google-sheets-date.util.js';
import { SheetWriteRange } from '../infra/google-sheets/google-sheets.types.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('TestBatchWrite');

  const spreadsheetId = googleSheetsConfig.spreadsheets.test;

  const productionId = googleSheetsConfig.spreadsheets.output;

  const databaseId = googleSheetsConfig.spreadsheets.database;

  if (!spreadsheetId) {
    throw new Error('Missing GOOGLE_TEST_SPREADSHEET_ID');
  }

  if (!productionId || !databaseId) {
    throw new Error('Missing production spreadsheet configuration');
  }

  if (spreadsheetId === productionId || spreadsheetId === databaseId) {
    throw new Error(
      'Test spreadsheet must be different from production spreadsheets',
    );
  }

  const dryRun = !process.argv.includes('--write');

  const app = await NestFactory.createApplicationContext(GoogleSheetsModule);

  try {
    const sheets = app.get(GoogleSheetsService);

    const branchName = 'Quận 10';

    const sheetName = branchName.replaceAll("'", "''");

    const barcode = '8809143459483';

    const expiryDate = '2027-12-01';

    const stockQuantity: number | null = null;
    logger.log(`Spreadsheet ID length: ${spreadsheetId.length}`);

    logger.log(
      `Spreadsheet ID: ${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-6)}`,
    );

    logger.log(`Sheet name: ${sheetName}`);

    logger.log(`Range: '${sheetName}'!A2:A`);

    const barcodeRows = await sheets.getValues({
      spreadsheetId,
      range: `'${sheetName}'!A2:A`,
      valueRenderOption: 'FORMATTED_VALUE',
    });

    const matchedRows: number[] = [];

    barcodeRows.forEach((row, index) => {
      const currentBarcode = String(row[0] ?? '').trim();

      if (currentBarcode === barcode) {
        matchedRows.push(index + 2);
      }
    });

    if (matchedRows.length === 0) {
      throw new Error(`Barcode not found: ${barcode}`);
    }

    if (matchedRows.length > 1) {
      throw new Error(`Duplicate barcode found: ${barcode}`);
    }

    const targetRow = matchedRows[0];

    if (targetRow === undefined) {
      throw new Error('Target row is undefined');
    }

    const expirySerial = toGoogleSheetsDateSerial(expiryDate);

    const updatedAtSerial = toGoogleSheetsDateTimeSerial(new Date());

    const data: SheetWriteRange[] = [
      {
        range: `'${sheetName}'!C${targetRow}`,
        values: [[expirySerial]],
      },
      {
        range: `'${sheetName}'!H${targetRow}`,
        values: [[updatedAtSerial]],
      },
      {
        range: `'${sheetName}'!J${targetRow}`,
        values: [[stockQuantity ?? '']],
      },
    ];

    logger.log(`Branch: ${branchName}`);
    logger.log(`Barcode: ${barcode}`);
    logger.log(`Target row: ${targetRow}`);
    logger.log(`Expiry date: ${expiryDate}`);
    logger.log(`Stock quantity: ${stockQuantity}`);
    logger.log(`Dry run: ${dryRun}`);

    console.table(
      data.map((item) => ({
        range: item.range,
        value: item.values[0]?.[0],
      })),
    );

    const result = await sheets.batchUpdateValues({
      spreadsheetId,
      data,
      valueInputOption: 'RAW',
      dryRun,
    });

    console.table([result]);

    if (!dryRun) {
      const verify = await sheets.batchGetValues({
        spreadsheetId,
        ranges: data.map((item) => item.range),
        valueRenderOption: 'UNFORMATTED_VALUE',
      });

      const verified = data.every((item, index) => {
        const rangeResult = verify[index];

        if (!rangeResult) {
          return false;
        }

        const expected = item.values[0]?.[0];

        const received = rangeResult.values[0]?.[0];

        if (expected === '') {
          return received === undefined || received === null || received === '';
        }

        if (typeof expected === 'number' && typeof received === 'number') {
          return Math.abs(expected - received) < 0.000001;
        }

        return expected === received;
      });

      if (!verified) {
        throw new Error('Write verification failed');
      }

      logger.log('Write verification successful');
    }
  } finally {
    await app.close();
  }
}
bootstrap().catch((error: unknown) => {
  if (error instanceof Error) {
    console.error('Error message:', error.message);

    if ('code' in error) {
      console.error('Error code:', error.code);
    }

    console.error('Stack trace:', error.stack);
  }

  process.exitCode = 1;
});
