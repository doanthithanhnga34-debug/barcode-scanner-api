import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { ERROR_CODE } from '../../common/constants/error-code.constant.js';

import { BusinessException } from '../../common/exceptions/business.exception.js';

import { googleSheetsConfig } from '../../config/index.js';

import { GoogleSheetsService } from '../../infra/google-sheets/google-sheets.service.js';

import { OutputIndexService } from '../output-index/output-index.service.js';

import type { OutputSheetIndex } from '../output-index/interfaces/output-index.interface.js';

import {
  EXPIRATION_BATCH,
  EXPIRATION_OUTPUT_COLUMN,
} from './constants/expiration.constant.js';

import type {
  ExpirationBatchWriteOptions,
  ExpirationBatchWriteResult,
  ExpirationWriteData,
  ExpirationWriteItem,
} from './interfaces/expiration-write.interface.js';

import { mapExpirationBatchRanges } from './mappers/expiration-write.mapper.js';

@Injectable()
export class ExpirationsRepository {
  private readonly logger = new Logger(ExpirationsRepository.name);

  constructor(
    private readonly googleSheetsService: GoogleSheetsService,
    private readonly outputIndexService: OutputIndexService,
  ) {}

  private validateBatch(items: readonly ExpirationWriteData[]): void {
    if (items.length === 0) {
      throw new BusinessException(
        ERROR_CODE.EMPTY_BATCH,
        'Batch must contain at least one item',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (items.length > EXPIRATION_BATCH.MAX_ITEMS) {
      throw new BusinessException(
        ERROR_CODE.BATCH_SIZE_EXCEEDED,
        `Maximum ${EXPIRATION_BATCH.MAX_ITEMS} items per batch`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const barcodes = new Set<string>();
    const requestIds = new Set<string>();

    for (const item of items) {
      const barcode = item.barcode.trim();

      if (!barcode) {
        throw new BusinessException(
          ERROR_CODE.INVALID_BARCODE,
          'Barcode is required',
          HttpStatus.BAD_REQUEST,
        );
      }

      if (requestIds.has(item.requestId)) {
        throw new BusinessException(
          ERROR_CODE.DUPLICATE_REQUEST_ID,
          'Duplicate request ID in batch',
          HttpStatus.BAD_REQUEST,
        );
      }

      if (barcodes.has(barcode)) {
        throw new BusinessException(
          ERROR_CODE.DUPLICATE_BATCH_BARCODE,
          `Duplicate barcode in batch: ${barcode}`,
          HttpStatus.CONFLICT,
        );
      }

      requestIds.add(item.requestId);
      barcodes.add(barcode);
    }
  }
  private resolveWriteItems(
    items: readonly ExpirationWriteData[],
    outputIndex: OutputSheetIndex,
  ): ExpirationWriteItem[] {
    return items.map((item) => {
      const barcode = item.barcode.trim();

      if (outputIndex.duplicateBarcodes.has(barcode)) {
        throw new BusinessException(
          ERROR_CODE.DUPLICATE_OUTPUT_BARCODE,
          `Duplicate barcode found in output sheet: ${barcode}`,
          HttpStatus.CONFLICT,
        );
      }

      const entry = outputIndex.entries.get(barcode);

      if (!entry) {
        throw new BusinessException(
          ERROR_CODE.OUTPUT_BARCODE_NOT_FOUND,
          `Barcode not found in output sheet: ${barcode}`,
          HttpStatus.NOT_FOUND,
        );
      }

      return {
        ...item,
        barcode,
        rowNumber: entry.rowNumber,
        operation: 'UPDATE' as const,
      };
    });
  }
  private async verifyTargetRows(
    spreadsheetId: string,
    sheetName: string,
    items: readonly ExpirationWriteItem[],
  ): Promise<boolean> {
    const escapedSheetName = sheetName.replaceAll("'", "''");

    const barcodeColumn = EXPIRATION_OUTPUT_COLUMN.BARCODE;

    const ranges = items.map(
      (item) => `'${escapedSheetName}'!${barcodeColumn}${item.rowNumber}`,
    );

    const result = await this.googleSheetsService.batchGetValues({
      spreadsheetId,
      ranges,
      valueRenderOption: 'FORMATTED_VALUE',
    });

    if (result.length !== items.length) {
      return false;
    }

    return items.every((item, index) => {
      const actualBarcode = String(result[index]?.values[0]?.[0] ?? '').trim();

      return actualBarcode === item.barcode;
    });
  }
  private async prepareWriteItems(
    spreadsheetId: string,
    sheetName: string,
    items: readonly ExpirationWriteData[],
  ): Promise<ExpirationWriteItem[]> {
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const outputIndex = await this.outputIndexService.getIndex(
        spreadsheetId,
        sheetName,
      );

      let resolvedItems: ExpirationWriteItem[];

      try {
        resolvedItems = this.resolveWriteItems(items, outputIndex);
      } catch (error: unknown) {
        if (
          error instanceof BusinessException &&
          error.code === ERROR_CODE.OUTPUT_BARCODE_NOT_FOUND &&
          attempt < maxAttempts
        ) {
          this.outputIndexService.invalidate(spreadsheetId, sheetName);

          continue;
        }

        throw error;
      }

      const isValid = await this.verifyTargetRows(
        spreadsheetId,
        sheetName,
        resolvedItems,
      );

      if (isValid) {
        return resolvedItems;
      }

      this.logger.warn(
        [
          'Output row mismatch',
          `sheet=${sheetName}`,
          `attempt=${attempt}`,
        ].join(' | '),
      );

      this.outputIndexService.invalidate(spreadsheetId, sheetName);
    }

    throw new BusinessException(
      ERROR_CODE.OUTPUT_ROW_MISMATCH,
      'Output sheet rows changed during processing',
      HttpStatus.CONFLICT,
    );
  }
  async batchUpdate({
    spreadsheetId,
    sheetName,
    items,
    dryRun = true,
  }: ExpirationBatchWriteOptions): Promise<ExpirationBatchWriteResult> {
    const startTime = performance.now();

    this.validateBatch(items);

    if (!spreadsheetId.trim() || !sheetName.trim()) {
      throw new Error('Spreadsheet ID and sheet name are required');
    }

    // Tạm thời chỉ cho phép ghi trên spreadsheet TEST.
    if (!dryRun) {
      const { test, database, output } = googleSheetsConfig.spreadsheets;

      if (
        !test ||
        !database ||
        !output ||
        spreadsheetId !== test ||
        test === database ||
        test === output
      ) {
        throw new Error(
          'Write is currently restricted to the test spreadsheet',
        );
      }
    }

    const prepareStart = performance.now();

    const resolvedItems = await this.prepareWriteItems(
      spreadsheetId,
      sheetName,
      items,
    );

    const prepareDurationMs = performance.now() - prepareStart;

    const mappingStart = performance.now();

    const ranges = mapExpirationBatchRanges(sheetName, resolvedItems);

    const mappingDurationMs = performance.now() - mappingStart;

    if (dryRun) {
      console.table(
        resolvedItems.map((item) => ({
          barcode: item.barcode,
          row: item.rowNumber,
          expiryDate: item.expiryDate,
          stock: item.stockQuantity,
          operation: item.operation,
        })),
      );
    }

    const result = await this.googleSheetsService.batchUpdateValues({
      spreadsheetId,
      data: ranges,
      valueInputOption: 'RAW',
      dryRun,
    });

    const durationMs = Math.round(performance.now() - startTime);

    this.logger.log(
      [
        'Expiration batch processed',
        `sheet=${sheetName}`,
        `items=${resolvedItems.length}`,
        `ranges=${ranges.length}`,
        `updatedCells=${result.totalUpdatedCells}`,
        `dryRun=${dryRun}`,
        `duration=${durationMs}ms`,
      ].join(' | '),
    );

    return {
      dryRun,
      totalItems: resolvedItems.length,
      plannedUpdates: resolvedItems.length,
      plannedInserts: 0,
      totalRanges: ranges.length,
      totalUpdatedCells: result.totalUpdatedCells,

      prepareDurationMs: Number(prepareDurationMs.toFixed(2)),

      mappingDurationMs: Number(mappingDurationMs.toFixed(4)),

      writeDurationMs: result.durationMs,

      durationMs,
    };
  }
}
