import { Inject, Injectable, Logger } from '@nestjs/common';

import type { sheets_v4 } from 'googleapis';

import { GOOGLE_SHEETS_CLIENT } from './google-sheets.constants.js';

import type {
  BatchGetValuesOptions,
  GetValuesOptions,
  SheetRangeResult,
  SheetValues,
} from './google-sheets.types.js';

@Injectable()
export class GoogleSheetsService {
  private readonly logger = new Logger(GoogleSheetsService.name);

  constructor(
    @Inject(GOOGLE_SHEETS_CLIENT)
    private readonly sheets: sheets_v4.Sheets,
  ) {}

  async getValues({
    spreadsheetId,
    range,
    valueRenderOption = 'FORMATTED_VALUE',
  }: GetValuesOptions): Promise<SheetValues> {
    const startTime = performance.now();

    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId,
      range,
      valueRenderOption,
    });

    const values: SheetValues = response.data.values ?? [];

    const duration = Math.round(performance.now() - startTime);

    this.logger.debug(
      `getValues | rows=${values.length} | duration=${duration}ms`,
    );

    return values;
  }

  async batchGetValues({
    spreadsheetId,
    ranges,
    valueRenderOption = 'FORMATTED_VALUE',
  }: BatchGetValuesOptions): Promise<SheetRangeResult[]> {
    if (ranges.length === 0) {
      return [];
    }

    const startTime = performance.now();

    const response = await this.sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges,
      valueRenderOption,
    });

    const valueRanges = response.data.valueRanges ?? [];

    const result: SheetRangeResult[] = valueRanges.map((item) => ({
      range: item.range ?? '',
      values: item.values ?? [],
    }));

    const duration = Math.round(performance.now() - startTime);

    this.logger.debug(
      `batchGetValues | ranges=${result.length} | duration=${duration}ms`,
    );

    return result;
  }
}
