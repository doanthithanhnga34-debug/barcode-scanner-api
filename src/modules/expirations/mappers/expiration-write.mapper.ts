import type { SheetWriteRange } from '../../../infra/google-sheets/google-sheets.types.js';

import {
  toGoogleSheetsDateSerial,
  toGoogleSheetsDateTimeSerial,
} from '../../../infra/google-sheets/google-sheets-date.util.js';

import { EXPIRATION_OUTPUT_COLUMN } from '../constants/expiration.constant.js';

import type { ExpirationWriteItem } from '../interfaces/expiration-write.interface.js';

export function mapExpirationWriteRanges(
  sheetName: string,
  item: ExpirationWriteItem,
): SheetWriteRange[] {
  const {
    barcode,
    productName,
    expiryDate,
    stockQuantity,
    scannedAt,
    rowNumber,
    operation,
  } = item;

  if (!Number.isSafeInteger(rowNumber) || rowNumber < 2) {
    throw new Error(`Invalid target row: ${rowNumber}`);
  }

  const escapedSheetName = sheetName.replaceAll("'", "''");

  const prefix = `'${escapedSheetName}'!`;

  const columns = EXPIRATION_OUTPUT_COLUMN;

  const expirySerial = toGoogleSheetsDateSerial(expiryDate);

  const updatedAtSerial = toGoogleSheetsDateTimeSerial(new Date(scannedAt));

  const ranges: SheetWriteRange[] = [];

  if (operation === 'INSERT') {
    ranges.push({
      range:
        `${prefix}${columns.BARCODE}${rowNumber}` +
        `:${columns.PRODUCT_NAME}${rowNumber}`,

      values: [[barcode, productName]],
    });
  }

  ranges.push(
    {
      range: `${prefix}${columns.EXPIRY_DATE}${rowNumber}`,
      values: [[expirySerial]],
    },

    {
      range: `${prefix}${columns.UPDATED_AT}${rowNumber}`,
      values: [[updatedAtSerial]],
    },

    {
      range: `${prefix}${columns.STOCK_QUANTITY}${rowNumber}`,
      values: [[stockQuantity ?? '']],
    },
  );

  return ranges;
}

export function mapExpirationBatchRanges(
  sheetName: string,
  items: readonly ExpirationWriteItem[],
): SheetWriteRange[] {
  const usedRows = new Set<number>();

  for (const item of items) {
    if (usedRows.has(item.rowNumber)) {
      throw new Error(`Duplicate target row: ${item.rowNumber}`);
    }

    usedRows.add(item.rowNumber);
  }

  return items.flatMap((item) => mapExpirationWriteRanges(sheetName, item));
}
