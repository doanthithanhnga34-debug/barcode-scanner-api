import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConcurrencyModule } from '../infra/concurrency/concurrency.module.js';
import { KeyedMutexService } from '../infra/concurrency/keyed-mutex.service.js';
import { ExpirationsWriteCoordinator } from '../modules/expirations/expirations-write-coordinator.service.js';
import { ExpirationsRepository } from '../modules/expirations/expirations.repository.js';
import type {
  ExpirationBatchWriteOptions,
  ExpirationBatchWriteResult,
} from '../modules/expirations/interfaces/expiration-write.interface.js';

interface Scenario {
  scenario: string;
  requests: number;
  branches?: number;
  separateFiles?: boolean;
  baseline?: boolean;
  repeatBarcode?: boolean;
  failures?: number[];
  sizes?: number[];
}

const scenarios: Scenario[] = [
  { scenario: 'Single', requests: 1 },
  { scenario: 'Direct baseline', requests: 20, baseline: true },
  { scenario: 'Same sheet', requests: 20 },
  { scenario: 'Seven branches', requests: 20, branches: 7 },
  { scenario: 'Twenty sheets', requests: 20, branches: 20 },
  {
    scenario: 'Separate files',
    requests: 20,
    branches: 20,
    separateFiles: true,
  },
  { scenario: 'Same barcode', requests: 20, repeatBarcode: true },
  { scenario: 'Failure recovery', requests: 10, failures: [0, 3, 6] },
  { scenario: 'Same sheet stress', requests: 100 },
  { scenario: 'Mixed batch sizes', requests: 5, sizes: [1, 5, 10, 20, 50] },
];

@Module({})
class BenchmarkModule {}

async function runScenario({
  scenario,
  requests,
  branches = 1,
  separateFiles = false,
  baseline = false,
  repeatBarcode = false,
  failures = [],
  sizes,
}: Scenario) {
  const lanes = Array.from({ length: branches }, () => ({
    active: 0,
    expected: [] as number[],
    started: [] as number[],
    finished: [] as number[],
  }));
  const inputs = Array.from(
    { length: requests },
    (_, id): ExpirationBatchWriteOptions => {
      const branch = id % branches;
      const lane = lanes[branch];
      assert.ok(lane);
      lane.expected.push(id);
      return {
        spreadsheetId: 'mock-' + (separateFiles ? branch : 0),
        sheetName: 'Branch ' + (separateFiles ? 0 : branch),
        dryRun: true,
        items: Array.from({ length: sizes?.[id] ?? 1 }, (_, index) => ({
          requestId: id + '-' + index,
          barcode: repeatBarcode ? 'same' : id + '-' + index,
          productName: 'Mock',
          expiryDate: '2027-01-01',
          stockQuantity: id,
          scannedAt: '2026-12-22T00:00:00Z',
        })),
      };
    },
  );
  const submitted = new Map<
    ExpirationBatchWriteOptions,
    { id: number; time: number }
  >();
  const failure = new Error('Expected failure');
  const waits: number[] = [];
  const executions: number[] = [];
  const latencies: number[] = [];
  let active = 0;
  let maxConcurrentWrites = 0;
  let maxConcurrentWritesPerKey = 0;
  let processedItems = 0;

  const repository = {
    async batchUpdate(
      input: ExpirationBatchWriteOptions,
    ): Promise<ExpirationBatchWriteResult> {
      const start = performance.now();
      const request = submitted.get(input);
      assert.ok(request);
      const { id, time } = request;
      const lane = lanes[id % branches];
      assert.ok(lane);
      waits.push(start - time);
      lane.started.push(id);
      processedItems += input.items.length;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, ++active);
      maxConcurrentWritesPerKey = Math.max(
        maxConcurrentWritesPerKey,
        ++lane.active,
      );
      try {
        await delay(100);
        if (failures.includes(id)) throw failure;
        const durationMs = performance.now() - start;
        return {
          dryRun: true,
          totalItems: input.items.length,
          plannedUpdates: input.items.length,
          plannedInserts: 0,
          totalRanges: input.items.length * 3,
          totalUpdatedCells: 0,
          prepareDurationMs: 0,
          mappingDurationMs: 0,
          writeDurationMs: durationMs,
          durationMs,
        };
      } finally {
        const end = performance.now();
        executions.push(end - start);
        latencies.push(end - time);
        lane.finished.push(id);
        lane.active--;
        active--;
      }
    },
  } satisfies Pick<ExpirationsRepository, 'batchUpdate'>;

  const app = await NestFactory.createApplicationContext(
    {
      module: BenchmarkModule,
      imports: [ConcurrencyModule],
      providers: [
        ExpirationsWriteCoordinator,
        { provide: ExpirationsRepository, useValue: repository },
      ],
    },
    { logger: false },
  );
  try {
    const mutex = app.get(KeyedMutexService);
    const writer = baseline ? repository : app.get(ExpirationsWriteCoordinator);
    const start = performance.now();
    const results = await Promise.allSettled(
      inputs.map((input, id) => {
        submitted.set(input, { id, time: performance.now() });
        return writer.batchUpdate(input);
      }),
    );
    const durationMs = Math.round(performance.now() - start);
    let failedRequests = 0;
    for (const [id, result] of results.entries()) {
      if (result.status === 'rejected') {
        assert.ok(failures.includes(id));
        assert.equal(result.reason, failure);
        failedRequests++;
      } else {
        assert.equal(result.value.totalItems, inputs[id]?.items.length);
      }
    }
    const totalItems = inputs.reduce(
      (sum, input) => sum + input.items.length,
      0,
    );
    assert.equal(processedItems, totalItems);
    assert.equal(waits.length, requests);
    assert.equal(failedRequests, failures.length);
    assert.equal(active, 0);
    assert.equal(mutex.activeKeyCount, 0);
    assert.equal(maxConcurrentWrites, baseline ? requests : branches);
    assert.equal(maxConcurrentWritesPerKey, baseline ? requests : 1);
    for (const lane of lanes) {
      assert.equal(lane.active, 0);
      assert.deepEqual(lane.started, lane.expected);
      if (!baseline) assert.deepEqual(lane.finished, lane.expected);
    }
    assert.ok(
      [...waits, ...executions].every((ms) => Number.isFinite(ms) && ms >= 0),
    );
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.ceil(requests * 0.95) - 1];
    assert.ok(p95 !== undefined);
    return {
      scenario,
      totalRequests: requests,
      totalItems,
      repositoryCalls: waits.length,
      successfulRequests: requests - failedRequests,
      failedRequests,
      durationMs,
      avgQueueWaitMs: average(waits),
      maxQueueWaitMs: Number(Math.max(...waits).toFixed(2)),
      avgExecutionMs: average(executions),
      p95LatencyMs: Number(p95.toFixed(2)),
      maxConcurrentWrites,
      maxConcurrentWritesPerKey,
      remainingKeys: mutex.activeKeyCount,
    };
  } finally {
    await app.close();
  }
}

function average(values: number[]): number {
  return Number(
    (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
  );
}

const rows = [];
for (const scenario of scenarios) rows.push(await runScenario(scenario));
console.table(rows);
