import type {
  SheetCell,
  SheetValues,
} from '../../../infra/google-sheets/google-sheets.types.js';

import { OUTPUT_INDEX_RANGE } from '../constants/output-index.constant.js';

import type {
  OutputIndexEntry,
  OutputSheetIndex,
} from '../interfaces/output-index.interface.js';

export function parseShelfLifeDays(
  value: SheetCell | undefined,
): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }

  const normalized = String(value).trim();

  if (!/^\d+$/.test(normalized)) {
    return null;
  }

  const days = Number(normalized);

  if (!Number.isSafeInteger(days) || days <= 0) {
    return null;
  }

  return days;
}

export function mapOutputSheetIndex(
  barcodeRows: SheetValues,
  shelfLifeRows: SheetValues,
): OutputSheetIndex {
  const entries = new Map<string, OutputIndexEntry>();

  const duplicateBarcodes = new Set<string>();

  for (let index = 0; index < barcodeRows.length; index++) {
    const barcode = String(barcodeRows[index]?.[0] ?? '').trim();

    if (!barcode) {
      continue;
    }

    if (duplicateBarcodes.has(barcode)) {
      continue;
    }

    if (entries.has(barcode)) {
      duplicateBarcodes.add(barcode);

      entries.delete(barcode);

      continue;
    }

    const shelfLifeDays = parseShelfLifeDays(shelfLifeRows[index]?.[0]);

    entries.set(barcode, {
      rowNumber: index + OUTPUT_INDEX_RANGE.FIRST_DATA_ROW,
      shelfLifeDays,
    });
  }

  return {
    entries,
    duplicateBarcodes,
    totalRows: barcodeRows.length,
  };
}
