import { randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { googleSheetsConfig } from '../config/index.js';

import { ExpirationsModule } from '../modules/expirations/expirations.module.js';

import { ExpirationsRepository } from '../modules/expirations/expirations.repository.js';

import type { ExpirationWriteData } from '../modules/expirations/interfaces/expiration-write.interface.js';

import { OutputIndexService } from '../modules/output-index/output-index.service.js';

import { getCurrentVietnamDate } from '../modules/expirations/utils/expiration-date.util.js';

interface BenchmarkResult {
  batchSize: number;
  ranges: number;
  updatedCells: number;
  prepareMs: number;
  mappingMs: number;
  writeMs: number;
  totalMs: number;
  avgMsPerProduct: number;
  dryRun: boolean;
}

const BENCHMARK_CONFIG = {
  SHEET_NAME: 'Quận 10',

  BATCH_SIZES: [1, 5, 10, 20, 50],

  DELAY_BETWEEN_BATCHES_MS: 1500,
} as const;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function generateBenchmarkItems(
  barcodes: readonly string[],
): ExpirationWriteData[] {
  const today = getCurrentVietnamDate();

  return barcodes.map((barcode, index) => ({
    requestId: randomUUID(),

    barcode,

    productName: `TEST PRODUCT ${index + 1}`,

    expiryDate: today,

    stockQuantity: index % 10 === 0 ? 0 : index + 1,

    scannedAt: new Date().toISOString(),
  }));
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('BenchmarkExpirationsRepository');

  const {
    test: spreadsheetId,
    database,
    output,
  } = googleSheetsConfig.spreadsheets;

  if (!spreadsheetId || !database || !output) {
    throw new Error('Missing spreadsheet configuration');
  }

  if (spreadsheetId === database || spreadsheetId === output) {
    throw new Error('Benchmark must use a separate TEST spreadsheet');
  }

  const dryRun = !process.argv.includes('--write');

  const sheetName = BENCHMARK_CONFIG.SHEET_NAME;

  const app = await NestFactory.createApplicationContext(ExpirationsModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const repository = app.get(ExpirationsRepository);

    const outputIndexService = app.get(OutputIndexService);

    const results: BenchmarkResult[] = [];

    logger.log('Starting benchmark');

    logger.log(`Sheet: ${sheetName}`);

    logger.log(`Dry run: ${dryRun}`);

    // Warm up Output Index
    const indexStart = performance.now();

    const outputIndex = await outputIndexService.getIndex(
      spreadsheetId,
      sheetName,
    );

    const indexDuration = performance.now() - indexStart;

    logger.log(`Index loaded: ${indexDuration.toFixed(2)}ms`);

    logger.log(`Available barcodes: ${outputIndex.entries.size}`);

    logger.log(`Duplicate barcodes: ${outputIndex.duplicateBarcodes.size}`);

    const maxBatchSize = Math.max(...BENCHMARK_CONFIG.BATCH_SIZES);

    const barcodes = Array.from(outputIndex.entries.keys()).slice(
      0,
      maxBatchSize,
    );

    if (barcodes.length < maxBatchSize) {
      throw new Error(`Expected at least ${maxBatchSize} valid barcodes`);
    }

    const benchmarkItems = generateBenchmarkItems(barcodes);

    console.table(
      benchmarkItems.slice(0, 5).map((item) => ({
        barcode: item.barcode,
        expiryDate: item.expiryDate,
        stockQuantity: item.stockQuantity,
        rowNumber: outputIndex.entries.get(item.barcode)?.rowNumber,
      })),
    );

    for (const batchSize of BENCHMARK_CONFIG.BATCH_SIZES) {
      logger.log(`Running benchmark: ${batchSize} products`);

      const items = benchmarkItems.slice(0, batchSize).map((item) => ({
        ...item,
        requestId: randomUUID(),
        scannedAt: new Date().toISOString(),
      }));

      const result = await repository.batchUpdate({
        spreadsheetId,
        sheetName,
        items,
        dryRun,
      });

      const expectedRanges = batchSize * 3;

      if (result.totalRanges !== expectedRanges) {
        throw new Error(
          `Expected ${expectedRanges} ranges, received ${result.totalRanges}`,
        );
      }

      if (!dryRun && result.totalUpdatedCells !== expectedRanges) {
        throw new Error(
          `Expected ${expectedRanges} updated cells, received ${result.totalUpdatedCells}`,
        );
      }

      if (dryRun && result.totalUpdatedCells !== 0) {
        throw new Error('Dry run must not update any cells');
      }

      results.push({
        batchSize,

        ranges: result.totalRanges,

        updatedCells: result.totalUpdatedCells,

        prepareMs: result.prepareDurationMs,

        mappingMs: result.mappingDurationMs,

        writeMs: result.writeDurationMs,

        totalMs: result.durationMs,

        avgMsPerProduct: Number((result.durationMs / batchSize).toFixed(2)),

        dryRun,
      });

      await delay(BENCHMARK_CONFIG.DELAY_BETWEEN_BATCHES_MS);
    }

    console.log('\n========== BENCHMARK RESULTS ==========\n');

    console.table(results);

    const totalItems = results.reduce((sum, item) => sum + item.batchSize, 0);

    const totalUpdatedCells = results.reduce(
      (sum, item) => sum + item.updatedCells,
      0,
    );

    const totalDuration = results.reduce((sum, item) => sum + item.totalMs, 0);

    const totalWriteDuration = results.reduce(
      (sum, item) => sum + item.writeMs,
      0,
    );

    logger.log(`Total batches: ${results.length}`);

    logger.log(`Total items processed: ${totalItems}`);

    logger.log(`Total updated cells: ${totalUpdatedCells}`);

    logger.log(`Total repository duration: ${totalDuration.toFixed(2)}ms`);

    logger.log(`Total write duration: ${totalWriteDuration.toFixed(2)}ms`);

    logger.log(
      `Average duration per product: ${(totalDuration / totalItems).toFixed(2)}ms`,
    );

    logger.log('Expiration Repository benchmark completed');
  } finally {
    await app.close();
  }
}

bootstrap().catch((error: unknown) => {
  if (error instanceof Error) {
    console.error('Benchmark failed:', error.message);

    console.error(error.stack);
  }

  process.exitCode = 1;
});
