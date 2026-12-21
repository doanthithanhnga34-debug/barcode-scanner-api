import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { googleSheetsConfig } from '../config/index.js';
import { CacheModule } from '../infra/cache/cache.module.js';
import { GoogleSheetsModule } from '../infra/google-sheets/google-sheets.module.js';
import { GoogleSheetsService } from '../infra/google-sheets/google-sheets.service.js';
import { MemoryCacheService } from '../infra/cache/memory-cache.service.js';

@Module({
  imports: [GoogleSheetsModule, CacheModule],
})
class BenchmarkModule {}

interface Product {
  barcode: string;
  name: string;
  image: string;
}

interface BenchmarkResult {
  scenario: string;
  requests: number;
  products: number;
  googleApiCalls: number;
  durationMs: number;
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('BenchmarkProductCache');

  const spreadsheetId = googleSheetsConfig.spreadsheets.database;

  if (!spreadsheetId) {
    throw new Error('Missing GOOGLE_DB_SPREADSHEET_ID');
  }

  const app = await NestFactory.createApplicationContext(BenchmarkModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const googleSheetsService = app.get(GoogleSheetsService);
    const cacheService = app.get(MemoryCacheService);

    const branchName = 'Quận 10';
    const branchId = '925719';

    const cacheKey = `products:${branchId}`;

    const ttlMs = 5 * 60 * 1000;

    let googleApiCalls = 0;

    const results: BenchmarkResult[] = [];

    const loadProducts = async (): Promise<Product[]> => {
      googleApiCalls++;

      logger.log(`Google Sheets API call #${googleApiCalls}`);

      const result = await googleSheetsService.batchGetValues({
        spreadsheetId,
        ranges: [`'${branchName}'!D2:E`, `'${branchName}'!S2:S`],
      });

      const productRows = result[0]?.values ?? [];
      const imageRows = result[1]?.values ?? [];

      return productRows
        .map((row, index) => ({
          barcode: String(row[0] ?? '').trim(),
          name: String(row[1] ?? '').trim(),
          image: String(imageRows[index]?.[0] ?? '').trim(),
        }))
        .filter((product) => product.barcode.length > 0);
    };

    function getProducts(): Promise<Product[]> {
      return cacheService.getOrSet<Product[]>({
        key: cacheKey,
        ttlMs,
        loader: loadProducts,
      });
    }

    async function runBenchmark(
      scenario: string,
      requests: number,
      expectedApiCalls: number,
    ): Promise<void> {
      logger.log(`Running: ${scenario}`);

      const beforeCalls = googleApiCalls;

      const startTime = performance.now();

      const responses = await Promise.all(
        Array.from({ length: requests }, () => getProducts()),
      );

      const duration = performance.now() - startTime;

      const apiCalls = googleApiCalls - beforeCalls;

      const productCount = responses[0]?.length ?? 0;

      const isConsistent = responses.every(
        (products) => products.length === productCount,
      );

      if (!isConsistent || productCount === 0) {
        throw new Error(`Invalid product data in ${scenario}`);
      }

      if (apiCalls !== expectedApiCalls) {
        throw new Error(
          `${scenario}: expected ${expectedApiCalls} API calls, received ${apiCalls}`,
        );
      }

      results.push({
        scenario,
        requests,
        products: productCount,
        googleApiCalls: apiCalls,
        durationMs: Number(duration.toFixed(2)),
      });
    }

    // Scenario 1: Cold cache
    cacheService.clear();

    await runBenchmark('Cache MISS', 1, 1);

    // Scenario 2: Warm cache
    await runBenchmark('Cache HIT', 1, 0);

    // Scenario 3: Concurrent requests with cold cache
    cacheService.clear();

    await runBenchmark('20 Concurrent MISS', 20, 1);

    // Scenario 4: Concurrent requests with warm cache
    await runBenchmark('20 Concurrent HIT', 20, 0);

    // Scenario 5: Cache invalidation
    cacheService.delete(cacheKey);

    await runBenchmark('Cache Invalidation', 1, 1);

    console.table(results);

    const totalRequests = results.reduce(
      (total, item) => total + item.requests,
      0,
    );

    const reduction = (1 - googleApiCalls / totalRequests) * 100;

    logger.log(`Total requests: ${totalRequests}`);

    logger.log(`Total Google API calls: ${googleApiCalls}`);

    logger.log(`API call reduction: ${reduction.toFixed(2)}%`);
  } finally {
    await app.close();
  }
}

bootstrap().catch((error: unknown) => {
  if (error instanceof Error) {
    console.error(`Benchmark failed: ${error.message}`);
  }

  process.exitCode = 1;
});
