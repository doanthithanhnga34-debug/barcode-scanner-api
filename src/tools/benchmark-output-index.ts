import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { googleSheetsConfig } from '../config/index.js';

import { OutputIndexModule } from '../modules/output-index/output-index.module.js';

import { OutputIndexService } from '../modules/output-index/output-index.service.js';

import { OutputIndexRepository } from '../modules/output-index/output-index.repository.js';

import type { OutputSheetIndex } from '../modules/output-index/interfaces/output-index.interface.js';

interface BenchmarkResult {
  scenario: string;
  requests: number;
  repositoryCalls: number;
  durationMs: number;
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('BenchmarkOutputIndex');

  const spreadsheetId = googleSheetsConfig.spreadsheets.test;

  if (!spreadsheetId) {
    throw new Error('Missing GOOGLE_TEST_SPREADSHEET_ID');
  }

  const app = await NestFactory.createApplicationContext(OutputIndexModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const indexService = app.get(OutputIndexService);

    const repository = app.get(OutputIndexRepository);

    const sheetName = 'Quận 10';

    const barcode = '8809143459483';

    const results: BenchmarkResult[] = [];

    let repositoryCalls = 0;

    // Theo dõi số lần Repository thực sự được gọi
    const originalLoad = repository.load.bind(repository);

    repository.load = async (
      id: string,
      name: string,
    ): Promise<OutputSheetIndex> => {
      repositoryCalls++;

      logger.log(`Repository call #${repositoryCalls}`);

      return originalLoad(id, name);
    };

    const getIndex = (): Promise<OutputSheetIndex> => {
      return indexService.getIndex(spreadsheetId, sheetName);
    };

    const runBenchmark = async (
      scenario: string,
      requests: number,
      expectedRepositoryCalls: number,
    ): Promise<OutputSheetIndex> => {
      logger.log(`Running: ${scenario}`);

      const beforeCalls = repositoryCalls;

      const startTime = performance.now();

      const responses = await Promise.all(
        Array.from({ length: requests }, () => getIndex()),
      );

      const durationMs = performance.now() - startTime;

      const actualCalls = repositoryCalls - beforeCalls;

      const firstIndex = responses[0];

      if (!firstIndex) {
        throw new Error('Output index is empty');
      }

      if (firstIndex.entries.size === 0) {
        throw new Error('No barcode found in output index');
      }

      const isConsistent = responses.every((index) => index === firstIndex);

      if (!isConsistent) {
        throw new Error(`Inconsistent index instances: ${scenario}`);
      }

      if (actualCalls !== expectedRepositoryCalls) {
        throw new Error(
          [
            `Benchmark failed: ${scenario}`,
            `Expected calls: ${expectedRepositoryCalls}`,
            `Actual calls: ${actualCalls}`,
          ].join(' | '),
        );
      }

      results.push({
        scenario,
        requests,
        repositoryCalls: actualCalls,
        durationMs: Number(durationMs.toFixed(4)),
      });

      return firstIndex;
    };

    // Scenario 1: Cache MISS
    indexService.invalidate(spreadsheetId, sheetName);

    const index = await runBenchmark('Cache MISS', 1, 1);

    // Thống kê dữ liệu
    const missingShelfLife = Array.from(index.entries.values()).filter(
      (entry) => entry.shelfLifeDays === null,
    ).length;

    logger.log(`Sheet: ${sheetName}`);

    logger.log(`Total rows: ${index.totalRows}`);

    logger.log(`Unique barcodes: ${index.entries.size}`);

    logger.log(`Duplicate barcodes: ${index.duplicateBarcodes.size}`);

    logger.log(`Missing shelf life: ${missingShelfLife}`);

    // Scenario 2: Cache HIT
    await runBenchmark('Cache HIT', 1, 0);

    // Scenario 3: Single barcode lookup
    const lookupStart = performance.now();

    const target = index.entries.get(barcode);

    const lookupDuration = performance.now() - lookupStart;

    if (index.duplicateBarcodes.has(barcode)) {
      throw new Error(`Duplicate barcode: ${barcode}`);
    }

    if (!target) {
      throw new Error(`Barcode not found: ${barcode}`);
    }

    logger.log(`Barcode: ${barcode}`);

    logger.log(`Target row: ${target.rowNumber}`);

    logger.log(`Shelf life: ${target.shelfLifeDays}`);

    if (target.rowNumber !== 352) {
      logger.warn(`Row changed from 352 to ${target.rowNumber}`);
    }

    results.push({
      scenario: 'Single Lookup',
      requests: 1,
      repositoryCalls: 0,
      durationMs: Number(lookupDuration.toFixed(6)),
    });

    // Scenario 4: 10.000 barcode lookups
    const barcodes = Array.from(index.entries.keys());

    const lookupCount = 10_000;

    let foundCount = 0;

    const bulkLookupStart = performance.now();

    for (let i = 0; i < lookupCount; i++) {
      const currentBarcode = barcodes[i % barcodes.length];

      if (currentBarcode !== undefined && index.entries.get(currentBarcode)) {
        foundCount++;
      }
    }

    const bulkLookupDuration = performance.now() - bulkLookupStart;

    if (foundCount !== lookupCount) {
      throw new Error(`Expected ${lookupCount} lookups, found ${foundCount}`);
    }

    results.push({
      scenario: '10,000 Lookups',
      requests: lookupCount,
      repositoryCalls: 0,
      durationMs: Number(bulkLookupDuration.toFixed(4)),
    });

    // Scenario 5: Concurrent MISS
    indexService.invalidate(spreadsheetId, sheetName);

    await runBenchmark('20 Concurrent MISS', 20, 1);

    // Scenario 6: Concurrent HIT
    await runBenchmark('20 Concurrent HIT', 20, 0);

    // Scenario 7: Cache Invalidation
    indexService.invalidate(spreadsheetId, sheetName);

    await runBenchmark('Cache Invalidation', 1, 1);

    // Final results
    console.table(results);

    logger.log(`Total repository calls: ${repositoryCalls}`);

    logger.log(`Total successful lookups: ${foundCount}`);

    logger.log(
      `Average lookup: ${(bulkLookupDuration / lookupCount).toFixed(6)}ms`,
    );

    logger.log('Output Index benchmark completed');
  } finally {
    await app.close();
  }
}

bootstrap().catch((error: unknown) => {
  if (error instanceof Error) {
    console.error('Benchmark failed:', error.message);
  }

  process.exitCode = 1;
});
