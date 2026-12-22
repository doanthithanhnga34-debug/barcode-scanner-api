import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { KeyedMutexService } from '../../infra/concurrency/keyed-mutex.service.js';
import { GOOGLE_SHEETS_CLIENT } from '../../infra/google-sheets/google-sheets.constants.js';
import {
  BATCHING_OPTIONS,
  batchingSchema,
  type BatchingOptions,
} from './config/expiration-batching.config.js';
import { ExpirationsBatchingService } from './expirations-batching.service.js';
import { ExpirationsWriteCoordinator } from './expirations-write-coordinator.service.js';
import { ExpirationsRepository } from './expirations.repository.js';
import { ExpirationsModule } from './expirations.module.js';
import type { ExpirationEnqueueOptions } from './interfaces/expiration-batching.interface.js';
import type { ExpirationBatchWriteOptions } from './interfaces/expiration-write.interface.js';

function input(
  id: number,
  sheetName = 'A',
  spreadsheetId = 'secret-file',
): ExpirationEnqueueOptions {
  return {
    spreadsheetId,
    sheetName,
    item: {
      requestId: String(id),
      barcode: 'sku' + id,
      stockQuantity: 0,
      productName: 'private-name',
      expiryDate: '2027-01-01',
      scannedAt: '2026-12-22T00:00:00Z',
    },
  };
}
function result({ items, dryRun = true }: ExpirationBatchWriteOptions) {
  return {
    dryRun,
    totalItems: items.length,
    plannedUpdates: items.length,
    plannedInserts: 0,
    totalRanges: items.length * 3,
    totalUpdatedCells: 0,
    prepareDurationMs: 0,
    mappingDurationMs: 0,
    writeDurationMs: 0,
    durationMs: 0,
  };
}
function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}
describe('ExpirationsBatchingService', () => {
  const write = vi.fn<ExpirationsRepository['batchUpdate']>();
  let service: ExpirationsBatchingService;
  let mutex: KeyedMutexService;
  function setup(options: Partial<BatchingOptions> = {}) {
    mutex = new KeyedMutexService();
    service = new ExpirationsBatchingService(
      new ExpirationsWriteCoordinator(mutex, { batchUpdate: write }),
      batchingSchema.parse(options),
    );
  }
  const advance = (ms = 500) => vi.advanceTimersByTimeAsync(ms);
  const submit = (n: number) =>
    Array.from({ length: n }, (_, i) => service.enqueue(input(i)));
  const sizes = () => write.mock.calls.map(([batch]) => batch.items.length);
  const ids = () =>
    write.mock.calls.map(([batch]) =>
      batch.items.map((item) => item.requestId),
    );
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    write
      .mockReset()
      .mockImplementation((options) => Promise.resolve(result(options)));
    setup();
  });
  afterEach(() => {
    const timers = vi.getTimerCount();
    vi.useRealTimers();
    vi.restoreAllMocks();
    expect(timers).toBe(0);
    expect(service.totalPendingItems).toBe(0);
    expect(service.activeBatchKeyCount).toBe(0);
    expect(service.inFlightBatchCount).toBe(0);
    expect(mutex.activeKeyCount).toBe(0);
  });
  it('flushes a single item only at the deadline', async () => {
    const pending = service.enqueue(input(1));
    await advance(499);
    expect(write).not.toHaveBeenCalled();
    await advance(1);
    await pending;
    expect(sizes()).toEqual([1]);
  });
  it.each([2, 20, 50, 51, 100])(
    'groups %i requests with immediate full batches',
    async (n) => {
      const pending = submit(n);
      await advance(0);
      expect(sizes()).toEqual(Array<number>(Math.floor(n / 50)).fill(50));
      await advance();
      await Promise.all(pending);
      expect(sizes()).toEqual([
        ...Array<number>(Math.floor(n / 50)).fill(50),
        ...(n % 50 ? [n % 50] : []),
      ]);
    },
  );
  it('does not debounce the first timer', async () => {
    const a = service.enqueue(input(1));
    await advance(450);
    const b = service.enqueue(input(2));
    await advance(50);
    expect(sizes()).toEqual([2]);
    await Promise.all([a, b]);
  });
  it('never dispatches an empty buffer', async () => {
    await advance(2000);
    await service.beforeApplicationShutdown();
    expect(write).not.toHaveBeenCalled();
  });
  it('clears the timer on size flush', async () => {
    const tasks = submit(50);
    expect(vi.getTimerCount()).toBe(0);
    await Promise.all(tasks);
  });
  it('ignores a stale callback for a replaced buffer', async () => {
    setup({ maxBatchSize: 2 });
    const spy = vi.spyOn(globalThis, 'setTimeout');
    const tasks = submit(3);
    const callback = spy.mock.calls[0]?.[0];
    if (typeof callback === 'function') Reflect.apply(callback, undefined, []);
    spy.mockRestore();
    await advance(0);
    expect(sizes()).toEqual([2]);
    await advance();
    await Promise.all(tasks);
    expect(sizes()).toEqual([2, 1]);
  });
  it('separates arrivals during an active write', async () => {
    const g = gate();
    write.mockImplementationOnce(async (options) => {
      await g.wait;
      return result(options);
    });
    const a = service.enqueue(input(0));
    await advance();
    const b = service.enqueue(input(1));
    await advance();
    expect(service.inFlightBatchCount).toBe(2);
    expect(sizes()).toEqual([1]);
    g.release();
    await Promise.all([a, b]);
    expect(ids()).toEqual([['0'], ['1']]);
  });
  it('does not double dispatch at a size and timer boundary', async () => {
    const pending = submit(49);
    await advance(499);
    pending.push(service.enqueue(input(49)));
    await advance(501);
    await Promise.all(pending);
    expect(sizes()).toEqual([50]);
  });
  it.each([
    ['sheets', input(2, 'B')],
    ['files', input(2, 'A', 'other')],
    ['modes', { ...input(2), dryRun: false }],
  ] as const)('isolates different %s', async (_, second) => {
    const tasks = [service.enqueue(input(1)), service.enqueue(second)];
    await advance();
    await Promise.all(tasks);
    expect(sizes()).toEqual([1, 1]);
    expect(write.mock.calls[1]?.[0]).toMatchObject({
      sheetName: second.sheetName,
      spreadsheetId: second.spreadsheetId,
      dryRun: second.dryRun ?? true,
    });
  });
  it('groups omitted dryRun with true', async () => {
    const tasks = [
      service.enqueue(input(1)),
      service.enqueue({ ...input(2), dryRun: true }),
    ];
    await advance();
    await Promise.all(tasks);
    expect(sizes()).toEqual([2]);
  });
  it.each(['sku1', ' sku1 ', 'sku1 '])(
    'splits on normalized barcode "%s" in FIFO order',
    async (barcode) => {
      const tasks = [
        ...submit(2),
        service.enqueue({ ...input(2), item: { ...input(2).item, barcode } }),
        service.enqueue(input(3)),
      ];
      await advance(0);
      expect(ids()).toEqual([['0', '1']]);
      await advance();
      await Promise.all(tasks);
      expect(ids()).toEqual([
        ['0', '1'],
        ['2', '3'],
      ]);
    },
  );
  it('splits repeated request IDs even with different barcodes', async () => {
    const tasks = [
      service.enqueue(input(1)),
      service.enqueue({
        ...input(2),
        item: { ...input(2).item, requestId: '1' },
      }),
    ];
    await advance();
    await Promise.all(tasks);
    expect(sizes()).toEqual([1, 1]);
  });
  it('protects special characters and component boundaries', async () => {
    const tasks = [
      service.enqueue(input(1, "O'Brien", 'x:y')),
      service.enqueue(input(2, "y:O'Brien", 'x')),
    ];
    expect(service.activeBatchKeyCount).toBe(2);
    await advance();
    await Promise.all(tasks);
    expect(sizes()).toEqual([1, 1]);
  });
  it('flushes in sheet order across mode changes', async () => {
    const tasks = [true, false, true, false].map((dryRun, i) =>
      service.enqueue({ ...input(i), dryRun }),
    );
    await advance();
    await Promise.all(tasks);
    expect(write.mock.calls.map(([b]) => b.dryRun)).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(ids()).toEqual([['0'], ['1'], ['2'], ['3']]);
  });
  it('preserves every item over overlapping flushes', async () => {
    const tasks = submit(499);
    await advance();
    await Promise.all(tasks);
    expect(ids().flat()).toEqual(
      Array.from({ length: 499 }, (_, i) => String(i)),
    );
  });
  it.each([true, false])(
    'returns only the caller identity and confirmed mode %s',
    async (dryRun) => {
      const tasks = [1, 2].map((i) => service.enqueue({ ...input(i), dryRun }));
      await advance();
      expect(await Promise.all(tasks)).toEqual(
        [1, 2].map((i) => ({
          requestId: String(i),
          barcode: 'sku' + i,
          dryRun,
          status: dryRun ? 'DRY_RUN_COMPLETED' : 'BATCH_COMPLETED',
        })),
      );
    },
  );
  it('keeps a snapshot of caller input', async () => {
    const item = { ...input(1).item };
    const task = service.enqueue({ ...input(1), item });
    item.barcode = 'changed';
    await advance();
    expect((await task).barcode).toBe('sku1');
  });
  it('does not resolve before the repository finishes', async () => {
    const g = gate();
    const done = vi.fn();
    write.mockImplementationOnce(async (b) => {
      await g.wait;
      return result(b);
    });
    const task = service.enqueue(input(1)).then(done);
    await advance();
    expect(done).not.toHaveBeenCalled();
    g.release();
    await task;
    expect(done).toHaveBeenCalledTimes(1);
  });
  it.each([0, null])('preserves stock %s', async (stockQuantity) => {
    const task = service.enqueue({
      ...input(1),
      item: { ...input(1).item, stockQuantity },
    });
    await advance();
    await task;
    expect(write.mock.calls[0]?.[0].items[0]?.stockQuantity).toBe(
      stockQuantity,
    );
  });
  it('rejects all callers without leaking another barcode', async () => {
    write.mockRejectedValueOnce(
      new BusinessException('OUTPUT_BARCODE_NOT_FOUND', 'sku1'),
    );
    const outcomes = Promise.allSettled(submit(3));
    await advance();
    for (const entry of await outcomes) {
      expect(entry).toMatchObject({
        status: 'rejected',
        reason: { code: 'EXPIRATION_BATCH_FAILED' },
      });
      expect(JSON.stringify(entry)).not.toContain('sku1');
    }
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('preserves a single caller business error', async () => {
    const error = new BusinessException('INVALID_BARCODE', 'invalid');
    write.mockRejectedValueOnce(error);
    const task = expect(service.enqueue(input(1))).rejects.toBe(error);
    await advance();
    await task;
  });
  it('continues after a failed batch', async () => {
    setup({ maxBatchSize: 2 });
    write.mockRejectedValueOnce(new Error('failure'));
    const entries = await Promise.allSettled(submit(4));
    expect(entries.map((e) => e.status)).toEqual([
      'rejected',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
    expect(sizes()).toEqual([2, 2]);
  });
  it('isolates branch failure', async () => {
    write.mockRejectedValueOnce(new Error('failure'));
    const outcomes = Promise.allSettled([
      service.enqueue(input(1)),
      service.enqueue(input(2, 'B')),
    ]);
    await advance();
    expect((await outcomes).map((e) => e.status)).toEqual([
      'rejected',
      'fulfilled',
    ]);
  });
  it('does not retry a rejected write', async () => {
    write.mockRejectedValueOnce(new Error('secret'));
    const task = expect(service.enqueue(input(1))).rejects.toMatchObject({
      code: 'EXPIRATION_BATCH_FAILED',
    });
    await advance(5000);
    await task;
    expect(sizes()).toEqual([1]);
  });
  it('handles a synchronous coordinator throw', async () => {
    vi.spyOn(
      ExpirationsWriteCoordinator.prototype,
      'batchUpdate',
    ).mockImplementationOnce(() => {
      throw new Error('sync');
    });
    const task = expect(service.enqueue(input(1))).rejects.toMatchObject({
      code: 'EXPIRATION_BATCH_FAILED',
    });
    await advance();
    await task;
  });
  it('fails safely if the execution mode is inconsistent', async () => {
    write.mockImplementationOnce((b) =>
      Promise.resolve({ ...result(b), dryRun: false }),
    );
    const task = expect(service.enqueue(input(1))).rejects.toMatchObject({
      code: 'EXPIRATION_BATCH_FAILED',
    });
    await advance();
    await task;
  });
  it.each([true, false])(
    'enforces shared sheet capacity before conflict or mode change %s',
    async (dryRun) => {
      setup({ maxPendingItemsPerKey: 1 });
      const first = service.enqueue(input(1));
      await expect(
        service.enqueue({ ...input(1), dryRun }),
      ).rejects.toMatchObject({ code: 'QUEUE_CAPACITY_EXCEEDED' });
      expect(write).not.toHaveBeenCalled();
      expect(service.totalPendingItems).toBe(1);
      await advance();
      await first;
    },
  );
  it('limits global capacity across sheets', async () => {
    setup({ maxPendingItemsPerKey: 1, maxPendingItemsTotal: 2 });
    const tasks = [service.enqueue(input(1)), service.enqueue(input(2, 'B'))];
    await expect(service.enqueue(input(3, 'C'))).rejects.toMatchObject({
      code: 'QUEUE_CAPACITY_EXCEEDED',
    });
    await advance();
    await Promise.all(tasks);
    expect(sizes()).toEqual([1, 1]);
  });
  it.each([1, 2])(
    'counts %i outstanding batches including mutex waiters',
    async (n) => {
      setup({ maxBatchSize: 1, maxPendingItemsPerKey: n });
      const g = gate();
      write.mockImplementationOnce(async (b) => {
        await g.wait;
        return result(b);
      });
      const tasks = submit(n);
      await advance(0);
      expect(service.inFlightBatchCount).toBe(n);
      expect(write).toHaveBeenCalledTimes(1);
      await expect(service.enqueue(input(9))).rejects.toMatchObject({
        code: 'QUEUE_CAPACITY_EXCEEDED',
      });
      g.release();
      await Promise.all(tasks);
    },
  );
  it.each([true, false])(
    'restores capacity after success=%s',
    async (success) => {
      setup({ maxBatchSize: 1, maxPendingItemsPerKey: 1 });
      if (!success) write.mockRejectedValueOnce(new Error('fail'));
      const outcomes = await Promise.allSettled(submit(1));
      expect(outcomes[0]?.status).toBe(success ? 'fulfilled' : 'rejected');
      await service.enqueue(input(2));
      expect(write).toHaveBeenCalledTimes(2);
    },
  );
  it('cleans up many independent keys', async () => {
    const tasks = Array.from({ length: 120 }, (_, i) =>
      service.enqueue(input(i, String(i))),
    );
    expect(service.activeBatchKeyCount).toBe(120);
    await advance();
    await Promise.all(tasks);
    expect(service.activeBatchKeyCount).toBe(0);
  });
  it('does not remove a new buffer when the previous batch settles', async () => {
    setup({ maxBatchSize: 2 });
    const tasks = submit(3);
    await advance(0);
    expect(service.activeBatchKeyCount).toBe(1);
    expect(service.totalPendingItems).toBe(1);
    await advance();
    await Promise.all(tasks);
  });
  it('drains all pending sheets immediately on shutdown', async () => {
    const tasks = [service.enqueue(input(1)), service.enqueue(input(2, 'B'))];
    await service.beforeApplicationShutdown();
    await Promise.all(tasks);
    expect(sizes()).toEqual([1, 1]);
  });
  it('rejects new arrivals after shutdown', async () => {
    await service.beforeApplicationShutdown();
    expect(service.isShuttingDown).toBe(true);
    await expect(service.enqueue(input(1))).rejects.toMatchObject({
      code: 'BATCHING_SHUTTING_DOWN',
    });
  });
  it('waits for an active batch', async () => {
    const g = gate();
    write.mockImplementationOnce(async (b) => {
      await g.wait;
      return result(b);
    });
    const tasks = submit(2);
    await advance();
    const done = vi.fn();
    const shutdown = service.beforeApplicationShutdown().then(done);
    await advance(50);
    expect(done).not.toHaveBeenCalled();
    g.release();
    await shutdown;
    await Promise.all(tasks);
    expect(done).toHaveBeenCalledTimes(1);
  });
  it.each([true, false])(
    'handles late settlement after timeout, success=%s',
    async (success) => {
      setup({ shutdownTimeoutMs: 10, maxBatchSize: 1 });
      const g = gate();
      write.mockImplementationOnce(async (b) => {
        await g.wait;
        if (!success) throw new Error('late');
        return result(b);
      });
      const settled = vi.fn();
      const outcomes = Promise.allSettled(
        submit(2).map((task) => task.finally(settled)),
      );
      const shutdown = service.beforeApplicationShutdown();
      await advance(10);
      await shutdown;
      for (const entry of await outcomes)
        expect(entry).toMatchObject({
          status: 'rejected',
          reason: { code: 'BATCHING_SHUTDOWN_TIMEOUT' },
        });
      expect(mutex.activeKeyCount).toBe(1);
      expect(service.totalPendingItems).toBe(2);
      expect(write).toHaveBeenCalledTimes(1);
      g.release();
      await advance(0);
      expect(write).toHaveBeenCalledTimes(2);
      expect(settled).toHaveBeenCalledTimes(2);
    },
  );
  it('shares one shutdown promise', async () => {
    const tasks = submit(3);
    const first = service.beforeApplicationShutdown();
    expect(service.beforeApplicationShutdown()).toBe(first);
    await first;
    await Promise.all(tasks);
    expect(sizes()).toEqual([3]);
  });
  it.each([
    { batchWindowMs: 0 },
    { maxBatchSize: 51 },
    { maxBatchSize: 1.2 },
    { shutdownTimeoutMs: -1 },
    { maxPendingItemsPerKey: 0 },
    { maxPendingItemsTotal: 1 },
    { batchWindowMs: 2147483648 },
  ])('rejects invalid options %j', (options) => {
    expect(batchingSchema.safeParse(options).success).toBe(false);
  });
  it('uses an overridden window', async () => {
    setup({ batchWindowMs: 30 });
    const tasks = submit(1);
    await advance(30);
    expect(sizes()).toEqual([1]);
    await Promise.all(tasks);
  });
  it('registers a singleton and flushes on module close', async () => {
    const module = await Test.createTestingModule({
      imports: [ExpirationsModule],
      providers: [
        {
          provide: 'consumer',
          inject: [ExpirationsBatchingService],
          useFactory: (batcher: ExpirationsBatchingService) => batcher,
        },
      ],
    })
      .overrideProvider(GOOGLE_SHEETS_CLIENT)
      .useValue({})
      .overrideProvider(ExpirationsRepository)
      .useValue({ batchUpdate: write })
      .overrideProvider(BATCHING_OPTIONS)
      .useValue({ batchWindowMs: 700 })
      .compile();
    await module.init();
    const batcher = module.get(ExpirationsBatchingService);
    expect(module.get('consumer')).toBe(batcher);
    const task = batcher.enqueue(input(1));
    await advance(500);
    expect(write).not.toHaveBeenCalled();
    await module.close();
    await task;
    expect(sizes()).toEqual([1]);
  });
  it('logs only safe batch diagnostics', async () => {
    const debug = vi.spyOn(Logger.prototype, 'debug');
    const tasks = submit(2);
    await advance();
    await Promise.all(tasks);
    const messages = JSON.stringify(debug.mock.calls);
    expect(messages).toContain('flushReason=TIME_WINDOW');
    expect(messages).toContain('batchDurationMs=');
    expect(messages).not.toMatch(/sku|secret-file|private-name/);
  });
});
