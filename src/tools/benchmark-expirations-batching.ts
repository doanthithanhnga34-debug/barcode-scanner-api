import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { BusinessException } from '../common/exceptions/business.exception.js';
import { ConcurrencyModule } from '../infra/concurrency/concurrency.module.js';
import { KeyedMutexService } from '../infra/concurrency/keyed-mutex.service.js';
import {
  BATCHING_OPTIONS,
  batchingSchema,
} from '../modules/expirations/config/expiration-batching.config.js';
import { ExpirationsBatchingService } from '../modules/expirations/expirations-batching.service.js';
import { ExpirationsWriteCoordinator } from '../modules/expirations/expirations-write-coordinator.service.js';
import { ExpirationsRepository } from '../modules/expirations/expirations.repository.js';
import type {
  ExpirationBatchWriteOptions,
  ExpirationBatchWriteResult,
} from '../modules/expirations/interfaces/expiration-write.interface.js';

interface Scenario {
  name: string;
  count: number;
  calls: number;
  direct?: boolean;
  branches?: number;
  barcodePeriod?: number;
  stream?: boolean;
  duringWrite?: boolean;
  failFirst?: boolean;
  rejected?: number;
  shutdown?: boolean;
  mixedModes?: boolean;
}

const scenarios: Scenario[] = [
  { name: 'Single direct', count: 1, calls: 1, direct: true },
  { name: 'Single batched', count: 1, calls: 1 },
  { name: '20 direct', count: 20, calls: 20, direct: true },
  { name: '20 batched', count: 20, calls: 1 },
  { name: '50 batched', count: 50, calls: 1 },
  { name: '51 batched', count: 51, calls: 2 },
  { name: '100 batched', count: 100, calls: 2 },
  { name: '500 batched', count: 500, calls: 10 },
  { name: '20 / 7 branches', count: 20, calls: 7, branches: 7 },
  { name: '100 / 7 branches', count: 100, calls: 7, branches: 7 },
  { name: 'Repeated barcode', count: 20, calls: 20, barcodePeriod: 1 },
  { name: 'Mixed conflicts', count: 20, calls: 5, barcodePeriod: 4 },
  { name: 'Continuous windows', count: 15, calls: 3, stream: true },
  { name: 'During write', count: 60, calls: 2, duringWrite: true },
  { name: 'Failure recovery', count: 100, calls: 2, failFirst: true },
  { name: 'Capacity', count: 501, calls: 10, rejected: 1 },
  { name: 'Shutdown', count: 20, calls: 1, shutdown: true },
  { name: 'Mode switches', count: 20, calls: 4, mixedModes: true },
];

@Module({})
class BenchmarkModule {}

function round(n: number) {
  return Number(n.toFixed(2));
}
function percentile(sorted: number[], p: number) {
  const value = sorted[Math.ceil(sorted.length * p) - 1];
  assert.ok(value !== undefined);
  return round(value);
}

async function run(s: Scenario) {
  const inputs = Array.from({ length: s.count }, (_, i) => ({
    spreadsheetId: 'mock',
    sheetName: 'Branch ' + (i % (s.branches ?? 1)),
    dryRun: !s.mixedModes || Math.floor(i / 5) % 2 === 0,
    item: {
      requestId: String(i),
      barcode: 'sku' + (i % (s.barcodePeriod ?? s.count)),
      productName: 'Example',
      expiryDate: '2027-01-01',
      stockQuantity: i,
      scannedAt: '2026-12-22T00:00:00Z',
    },
  }));
  const calls: ExpirationBatchWriteOptions[] = [];
  const active = new Map<string, number>();
  let peak = 0;
  let signalStart: (() => void) | undefined;
  const repository = {
    async batchUpdate(
      options: ExpirationBatchWriteOptions,
    ): Promise<ExpirationBatchWriteResult> {
      const start = performance.now();
      calls.push(options);
      const fail = s.failFirst && calls.length === 1;
      const key = options.sheetName;
      const concurrent = (active.get(key) ?? 0) + 1;
      active.set(key, concurrent);
      peak = Math.max(peak, concurrent);
      signalStart?.();
      try {
        await delay(100);
        if (fail) throw new Error('Simulated failure');
        const n = options.items.length;
        const durationMs = performance.now() - start;
        return {
          dryRun: options.dryRun ?? true,
          totalItems: n,
          plannedUpdates: n,
          plannedInserts: 0,
          totalRanges: n * 3,
          totalUpdatedCells: 0,
          prepareDurationMs: 0,
          mappingDurationMs: 0,
          writeDurationMs: durationMs,
          durationMs,
        };
      } finally {
        active.set(key, (active.get(key) ?? 1) - 1);
      }
    },
  } satisfies Pick<ExpirationsRepository, 'batchUpdate'>;
  const app = await NestFactory.createApplicationContext(
    {
      module: BenchmarkModule,
      imports: [ConcurrencyModule],
      providers: [
        ExpirationsBatchingService,
        ExpirationsWriteCoordinator,
        { provide: BATCHING_OPTIONS, useValue: batchingSchema.parse({}) },
        { provide: ExpirationsRepository, useValue: repository },
      ],
    },
    { logger: false },
  );
  try {
    const service = app.get(ExpirationsBatchingService);
    const coordinator = app.get(ExpirationsWriteCoordinator);
    const mutex = app.get(KeyedMutexService);
    const latencies: number[] = [];
    const start = performance.now();
    async function submit(input: (typeof inputs)[number]) {
      const time = performance.now();
      try {
        if (s.direct)
          await coordinator.batchUpdate({ ...input, items: [input.item] });
        else {
          const ack = await service.enqueue(input);
          assert.deepEqual(ack, {
            requestId: input.item.requestId,
            barcode: input.item.barcode,
            dryRun: input.dryRun,
            status: input.dryRun ? 'DRY_RUN_COMPLETED' : 'BATCH_COMPLETED',
          });
        }
      } finally {
        latencies.push(performance.now() - time);
      }
    }
    // Observe each wave immediately, including rejections while later waves are arriving.
    const waves: Promise<PromiseSettledResult<void>[]>[] = [];
    if (s.stream) {
      // Submit another item every 100 ms, synchronizing window boundaries with actual dispatch.
      let index = 0;
      for (let window = 0; window < s.calls; window++) {
        const started = new Promise<void>((resolve) => {
          signalStart = resolve;
        });
        for (let i = 0; i < 5; i++) {
          const input = inputs[index++];
          assert.ok(input);
          waves.push(Promise.allSettled([submit(input)]));
          if (i < 4) await delay(100);
        }
        await started;
      }
    } else if (s.duringWrite) {
      const started = new Promise<void>((resolve) => {
        signalStart = resolve;
      });
      waves.push(Promise.allSettled(inputs.slice(0, 50).map(submit)));
      await started;
      assert.equal(service.inFlightBatchCount, 1);
      waves.push(Promise.allSettled(inputs.slice(50).map(submit)));
    } else {
      waves.push(Promise.allSettled(inputs.map(submit)));
      if (s.shutdown) await service.beforeApplicationShutdown();
    }
    const outcomes = (await Promise.all(waves)).flat();
    const elapsed = performance.now() - start;
    const accepted = s.count - (s.rejected ?? 0);
    let failed = 0;
    let rejected = 0;
    assert.equal(outcomes.length, s.count);
    for (const [i, outcome] of outcomes.entries()) {
      if (outcome.status === 'fulfilled') continue;
      const error: unknown = outcome.reason;
      if (!(error instanceof BusinessException)) throw error;
      if (i >= accepted) {
        assert.equal(error.code, 'QUEUE_CAPACITY_EXCEEDED');
        rejected++;
      } else {
        assert.ok(s.failFirst && i < 50);
        assert.equal(error.code, 'EXPIRATION_BATCH_FAILED');
        failed++;
      }
    }
    assert.equal(failed, s.failFirst ? 50 : 0);
    assert.equal(rejected, s.rejected ?? 0);
    assert.equal(calls.length, s.calls, s.name);
    const sizes = calls.map((c) => c.items.length);
    for (const call of calls) {
      assert.ok(call.items.length > 0 && call.items.length <= 50);
      assert.equal(
        new Set(call.items.map((item) => item.barcode.trim())).size,
        call.items.length,
      );
      for (const item of call.items) {
        const original = inputs[Number(item.requestId)];
        assert.ok(original);
        assert.equal(call.spreadsheetId, original.spreadsheetId);
        assert.equal(call.sheetName, original.sheetName);
        assert.equal(call.dryRun, original.dryRun);
        assert.deepEqual(item, original.item);
      }
    }
    for (const sheet of new Set(inputs.map((i) => i.sheetName))) {
      const expected = inputs
        .slice(0, accepted)
        .filter((i) => i.sheetName === sheet)
        .map((i) => i.item.requestId);
      const actual = calls
        .filter((c) => c.sheetName === sheet)
        .flatMap((c) => c.items.map((i) => i.requestId));
      assert.deepEqual(actual, expected);
    }
    assert.equal(peak, 1);
    assert.ok([...active.values()].every((n) => n === 0));
    assert.equal(service.totalPendingItems, 0);
    assert.equal(service.activeBatchKeyCount, 0);
    assert.equal(service.inFlightBatchCount, 0);
    assert.equal(mutex.activeKeyCount, 0);
    latencies.sort((a, b) => a - b);
    assert.equal(latencies.length, s.count);
    const successful = accepted - failed;
    return {
      scenario: s.name,
      totalRequests: s.count,
      totalItems: inputs.length,
      repositoryCalls: calls.length,
      successfulRequests: successful,
      failedRequests: failed,
      rejectedRequests: rejected,
      avgBatchSize: round(accepted / calls.length),
      maxBatchSize: Math.max(...sizes),
      durationMs: round(elapsed),
      avgLatencyMs: round(
        latencies.reduce((sum, n) => sum + n, 0) / latencies.length,
      ),
      p50LatencyMs: percentile(latencies, 0.5),
      p95LatencyMs: percentile(latencies, 0.95),
      p99LatencyMs: percentile(latencies, 0.99),
      maxConcurrentWritesPerKey: peak,
      remainingPendingItems: service.totalPendingItems,
      remainingBatchKeys: service.activeBatchKeyCount,
      remainingMutexKeys: mutex.activeKeyCount,
      repositoryCallReductionPct: round(100 * (1 - calls.length / accepted)),
      throughputRps: round((successful * 1000) / elapsed),
    };
  } finally {
    await app.close();
  }
}

const rows = [];
for (const scenario of scenarios) rows.push(await run(scenario));
console.table(rows);
