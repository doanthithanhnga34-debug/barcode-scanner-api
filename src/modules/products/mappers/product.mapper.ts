import {
  SheetCell,
  SheetValues,
} from '../../../infra/google-sheets/google-sheets.types.js';
import type {
  Product,
  ProductCatalog,
  ShelfLifeMap,
} from '../interfaces/product.interface.js';

export function parseShelfLifeDays(
  value: SheetCell | undefined,
): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }

  const normalized = String(value).trim();

  if (!normalized) {
    return null;
  }

  if (!/^\d+$/.test(normalized)) {
    return null;
  }

  const days = Number(normalized);

  if (!Number.isSafeInteger(days) || days <= 0) {
    return null;
  }

  return days;
}

export function mapShelfLifeByBarcode(
  barcodeRows: SheetValues,
  shelfLifeRows: SheetValues,
): ShelfLifeMap {
  const shelfLifeMap = new Map<string, number>();

  for (let index = 0; index < barcodeRows.length; index++) {
    const barcode = String(barcodeRows[index]?.[0] ?? '').trim();

    if (!barcode) {
      continue;
    }

    const shelfLifeDays = parseShelfLifeDays(shelfLifeRows[index]?.[0]);

    if (shelfLifeDays === null) {
      continue;
    }

    shelfLifeMap.set(barcode, shelfLifeDays);
  }

  return shelfLifeMap;
}

export function mapProductCatalog(
  productRows: SheetValues,
  imageRows: SheetValues,
  shelfLifeMap: ShelfLifeMap,
): ProductCatalog {
  const catalog: Record<string, Product> = Object.create(null);

  for (let index = 0; index < productRows.length; index++) {
    const row = productRows[index];

    if (!row) {
      continue;
    }

    const barcode = String(row[0] ?? '').trim();
    const name = String(row[1] ?? '').trim();

    if (!barcode) {
      continue;
    }

    const image = String(imageRows[index]?.[0] ?? '').trim();

    const shelfLifeDays = shelfLifeMap.get(barcode) ?? null;

    catalog[barcode] = {
      barcode,
      name,
      image: image || null,
      shelfLifeDays,
    };
  }

  return catalog;
}
