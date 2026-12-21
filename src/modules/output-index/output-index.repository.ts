import { Injectable, Logger } from '@nestjs/common';

import { GoogleSheetsService } from '../../infra/google-sheets/google-sheets.service.js';

import { OUTPUT_INDEX_RANGE } from './constants/output-index.constant.js';

import type { OutputSheetIndex } from './interfaces/output-index.interface.js';

import { mapOutputSheetIndex } from './mappers/output-index.mapper.js';

@Injectable()
export class OutputIndexRepository {
  private readonly logger = new Logger(OutputIndexRepository.name);

  constructor(private readonly googleSheetsService: GoogleSheetsService) {}

  async load(
    spreadsheetId: string,
    sheetName: string,
  ): Promise<OutputSheetIndex> {
    const startTime = performance.now();

    const escapedSheetName = sheetName.replaceAll("'", "''");

    const [barcodeRange, shelfLifeRange] =
      await this.googleSheetsService.batchGetValues({
        spreadsheetId,

        ranges: [
          `'${escapedSheetName}'!${OUTPUT_INDEX_RANGE.BARCODE}`,
          `'${escapedSheetName}'!${OUTPUT_INDEX_RANGE.SHELF_LIFE}`,
        ],

        valueRenderOption: 'FORMATTED_VALUE',
      });

    if (!barcodeRange || !shelfLifeRange) {
      throw new Error('Incomplete output sheet index response');
    }

    const result = mapOutputSheetIndex(
      barcodeRange.values,
      shelfLifeRange.values,
    );

    const durationMs = Math.round(performance.now() - startTime);

    this.logger.log(
      [
        'Output index loaded',
        `sheet=${sheetName}`,
        `rows=${result.totalRows}`,
        `unique=${result.entries.size}`,
        `duplicates=${result.duplicateBarcodes.size}`,
        `duration=${durationMs}ms`,
      ].join(' | '),
    );

    return result;
  }
}
