import { Injectable, Logger } from '@nestjs/common';

import { googleSheetsConfig } from '../../config/index.js';

import type { Branch } from '../branches/branch.interface.js';

import {
  PRODUCT_DB_RANGE,
  PRODUCT_OUTPUT_RANGE,
} from './constants/product.constant.js';

import type {
  ProductCatalog,
  ShelfLifeMap,
} from './interfaces/product.interface.js';

import {
  mapProductCatalog,
  mapShelfLifeByBarcode,
} from './mappers/product.mapper.js';
import { SheetValues } from '../../infra/google-sheets/google-sheets.types.js';
import { GoogleSheetsService } from '../../infra/google-sheets/google-sheets.service.js';

interface ProductSheetData {
  productRows: SheetValues;
  imageRows: SheetValues;
}

@Injectable()
export class ProductsRepository {
  private readonly logger = new Logger(ProductsRepository.name);

  constructor(private readonly googleSheetsService: GoogleSheetsService) {}

  async findAllByBranch(branch: Branch): Promise<ProductCatalog> {
    const startTime = performance.now();

    const [productData, shelfLifeMap] = await Promise.all([
      this.getProductData(branch),
      this.getShelfLifeData(branch),
    ]);

    const catalog = mapProductCatalog(
      productData.productRows,
      productData.imageRows,
      shelfLifeMap,
    );

    const products = Object.values(catalog);

    const missingShelfLife = products.filter(
      (product) => product.shelfLifeDays === null,
    ).length;

    const duration = Math.round(performance.now() - startTime);

    this.logger.log(
      [
        'Product catalog loaded',
        `branch=${branch.id}`,
        `products=${products.length}`,
        `missingShelfLife=${missingShelfLife}`,
        `duration=${duration}ms`,
      ].join(' | '),
    );

    return catalog;
  }

  private async getProductData(branch: Branch): Promise<ProductSheetData> {
    const spreadsheetId = googleSheetsConfig.spreadsheets.database;

    if (!spreadsheetId) {
      throw new Error('Missing GOOGLE_DB_SPREADSHEET_ID');
    }

    const sheetName = this.escapeSheetName(branch.productSheetName);

    const [productRange, imageRange] =
      await this.googleSheetsService.batchGetValues({
        spreadsheetId,
        ranges: [
          `'${sheetName}'!${PRODUCT_DB_RANGE.PRODUCT_INFO}`,
          `'${sheetName}'!${PRODUCT_DB_RANGE.PRODUCT_IMAGE}`,
        ],
        valueRenderOption: 'FORMATTED_VALUE',
      });

    if (!productRange || !imageRange) {
      throw new Error('Incomplete product database response');
    }

    return {
      productRows: productRange.values,
      imageRows: imageRange.values,
    };
  }

  private async getShelfLifeData(branch: Branch): Promise<ShelfLifeMap> {
    const spreadsheetId = googleSheetsConfig.spreadsheets.output;

    if (!spreadsheetId) {
      throw new Error('Missing GOOGLE_OUTPUT_SPREADSHEET_ID');
    }

    const sheetName = this.escapeSheetName(branch.expirySheetName);

    const [barcodeRange, shelfLifeRange] =
      await this.googleSheetsService.batchGetValues({
        spreadsheetId,
        ranges: [
          `'${sheetName}'!${PRODUCT_OUTPUT_RANGE.BARCODE}`,
          `'${sheetName}'!${PRODUCT_OUTPUT_RANGE.SHELF_LIFE}`,
        ],
        valueRenderOption: 'FORMATTED_VALUE',
      });

    if (!barcodeRange || !shelfLifeRange) {
      throw new Error('Incomplete shelf life response');
    }

    return mapShelfLifeByBarcode(barcodeRange.values, shelfLifeRange.values);
  }

  private escapeSheetName(sheetName: string): string {
    return sheetName.replaceAll("'", "''");
  }
}
