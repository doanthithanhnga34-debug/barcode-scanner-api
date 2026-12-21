import type { SheetValues } from '../../../infra/google-sheets/google-sheets.types.js';

import type { OutputSheetIndex } from '../../output-index/interfaces/output-index.interface.js';

import type {
  Product,
  ProductCatalog,
} from '../interfaces/product.interface.js';

export function mapProductCatalog(
  productRows: SheetValues,
  imageRows: SheetValues,
  outputIndex: OutputSheetIndex,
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

    const outputEntry = outputIndex.entries.get(barcode);

    catalog[barcode] = {
      barcode,
      name,
      image: image || null,
      shelfLifeDays: outputEntry?.shelfLifeDays ?? null,
    };
  }

  return catalog;
}
