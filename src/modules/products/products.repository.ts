import { Injectable, Logger } from '@nestjs/common';

import { googleSheetsConfig } from '../../config/index.js';

import { GoogleSheetsService } from '../../infra/google-sheets/google-sheets.service.js';

import type { SheetValues } from '../../infra/google-sheets/google-sheets.types.js';

import type { Branch } from '../branches/branch.interface.js';

import { OutputIndexService } from '../output-index/output-index.service.js';

import { PRODUCT_DB_RANGE } from './constants/product.constant.js';

import type { ProductCatalog } from './interfaces/product.interface.js';

import { mapProductCatalog } from './mappers/product.mapper.js';

interface ProductSheetData {
  productRows: SheetValues;
  imageRows: SheetValues;
}

@Injectable()
export class ProductsRepository {
  private readonly logger = new Logger(ProductsRepository.name);

  constructor(
    private readonly googleSheetsService: GoogleSheetsService,
    private readonly outputIndexService: OutputIndexService,
  ) {}

  async findAllByBranch(branch: Branch): Promise<ProductCatalog> {
    const startTime = performance.now();

    const outputSpreadsheetId = googleSheetsConfig.spreadsheets.output;

    if (!outputSpreadsheetId) {
      throw new Error('Missing GOOGLE_OUTPUT_SPREADSHEET_ID');
    }

    const [productData, outputIndex] = await Promise.all([
      this.getProductData(branch),

      this.outputIndexService.getIndex(
        outputSpreadsheetId,
        branch.expirySheetName,
      ),
    ]);

    const catalog = mapProductCatalog(
      productData.productRows,
      productData.imageRows,
      outputIndex,
    );

    const products = Object.values(catalog);

    const missingShelfLife = products.filter(
      (product) => product.shelfLifeDays === null,
    ).length;

    const durationMs = Math.round(performance.now() - startTime);

    this.logger.log(
      [
        'Product catalog loaded',
        `branch=${branch.id}`,
        `products=${products.length}`,
        `missingShelfLife=${missingShelfLife}`,
        `duplicates=${outputIndex.duplicateBarcodes.size}`,
        `duration=${durationMs}ms`,
      ].join(' | '),
    );

    return catalog;
  }

  private async getProductData(branch: Branch): Promise<ProductSheetData> {
    const spreadsheetId = googleSheetsConfig.spreadsheets.database;

    if (!spreadsheetId) {
      throw new Error('Missing GOOGLE_DB_SPREADSHEET_ID');
    }

    const sheetName = branch.productSheetName.replaceAll("'", "''");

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
}
