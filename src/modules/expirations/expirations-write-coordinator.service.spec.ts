import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_CODE } from '../../common/constants/error-code.constant.js';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { ConcurrencyModule } from '../../infra/concurrency/concurrency.module.js';
import { KeyedMutexService } from '../../infra/concurrency/keyed-mutex.service.js';
import { GOOGLE_SHEETS_CLIENT } from '../../infra/google-sheets/google-sheets.constants.js';
import { ExpirationsModule } from './expirations.module.js';
import { ExpirationsRepository } from './expirations.repository.js';
import { ExpirationsWriteCoordinator } from './expirations-write-coordinator.service.js';
import type {
  ExpirationBatchWriteOptions,
  ExpirationBatchWriteResult,
} from './interfaces/expiration-write.interface.js';

function batch(
  id: number,
  sheetName = 'Branch',
  spreadsheetId = 'private-id',
): ExpirationBatchWriteOptions {
  return {
    spreadsheetId,
    sheetName,
    items: [
      {
        requestId: String(id),
        barcode: 'barcode-' + id,
        stockQuantity: 0,
        productName: 'private-product',
        expiryDate: '2027-01-01',
        scannedAt: '2026-12-22T00:00:00Z',
      },
    ],
  };
}

const result: ExpirationBatchWriteResult = {
  dryRun: true,
  totalItems: 1,
  plannedUpdates: 1,
  plannedInserts: 0,
  totalRanges: 3,
  totalUpdatedCells: 0,
  prepareDurationMs: 1,
  mappingDurationMs: 1,
  writeDurationMs: 0,
  durationMs: 2,
};

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}

describe('ExpirationsWriteCoordinator', () => {
  const write = vi.fn<ExpirationsRepository['batchUpdate']>();
  let mutex: KeyedMutexService;
  let coordinator: ExpirationsWriteCoordinator;
  beforeEach(() => {
    write.mockReset().mockResolvedValue(result);
    mutex = new KeyedMutexService();
    coordinator = new ExpirationsWriteCoordinator(mutex, {
      batchUpdate: write,
    });
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    expect(mutex.activeKeyCount).toBe(0);
  });

  it('completes a single batch', async () => {
    expect((await coordinator.batchUpdate(batch(1))).totalItems).toBe(1);
  });
  it('forwards the original input', async () => {
    const input = batch(1);
    await coordinator.batchUpdate(input);
    expect(write.mock.calls[0]?.[0]).toBe(input);
  });
  it('returns the unmodified result', async () => {
    expect(await coordinator.batchUpdate(batch(1))).toBe(result);
  });
  it('calls the repository exactly once', async () => {
    await coordinator.batchUpdate(batch(1));
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('preserves multiple items', async () => {
    const items = [...batch(1).items, ...batch(2).items];
    await coordinator.batchUpdate({ ...batch(1), items });
    expect(write.mock.calls[0]?.[0].items).toBe(items);
  });
  it('preserves zero stock', async () => {
    await coordinator.batchUpdate(batch(1));
    expect(write.mock.calls[0]?.[0].items[0]?.stockQuantity).toBe(0);
  });
  it.each([true, false])('forwards dryRun %s', async (dryRun) => {
    await coordinator.batchUpdate({ ...batch(1), dryRun });
    expect(write.mock.calls[0]?.[0].dryRun).toBe(dryRun);
  });
  it('leaves omitted dryRun to repository defaults', async () => {
    await coordinator.batchUpdate(batch(1));
    expect(write.mock.calls[0]?.[0]).not.toHaveProperty('dryRun');
  });

  async function checkParallel(inputs: ExpirationBatchWriteOptions[]) {
    const release = gate();
    const entered = gate();
    write.mockImplementation(async () => {
      if (write.mock.calls.length === inputs.length) entered.open();
      await release.wait;
      return result;
    });
    const tasks = inputs.map((input) => coordinator.batchUpdate(input));
    await entered.wait;
    expect(mutex.activeKeyCount).toBe(inputs.length);
    release.open();
    await Promise.all(tasks);
  }
  it('runs different sheets concurrently', () =>
    checkParallel([batch(1, 'A'), batch(2, 'B')]));
  it('runs identical sheet names on different spreadsheets concurrently', () =>
    checkParallel([batch(1, 'A', 'one'), batch(2, 'A', 'two')]));
  it('keeps delimiter and quote characters distinct', () =>
    checkParallel([batch(1, "O'Brien", 'x:y'), batch(2, "y:O'Brien", 'x')]));
  it('runs seven branches concurrently', () =>
    checkParallel(Array.from({ length: 7 }, (_, i) => batch(i, String(i)))));

  async function checkSerial(inputs: ExpirationBatchWriteOptions[]) {
    const release = gate();
    const entered = gate();
    let active = 0;
    let peak = 0;
    write.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      entered.open();
      await release.wait;
      active--;
      return result;
    });
    const tasks = inputs.map((input) => coordinator.batchUpdate(input));
    await entered.wait;
    expect(write).toHaveBeenCalledTimes(1);
    release.open();
    await Promise.all(tasks);
    expect(peak).toBe(1);
    expect(write.mock.calls.map(([input]) => input)).toEqual(inputs);
  }
  it('serializes the same sheet', () => checkSerial([batch(1), batch(2)]));
  it('preserves enqueue order', () =>
    checkSerial([batch(4), batch(1), batch(3)]));
  it('serializes 20 requests', () =>
    checkSerial(Array.from({ length: 20 }, (_, i) => batch(i))));
  it('shares a lock across dry run modes', () =>
    checkSerial([
      { ...batch(1), dryRun: false },
      { ...batch(2), dryRun: true },
      batch(3),
    ]));
  it('processes repeated barcodes without dropping requests', () =>
    checkSerial([
      batch(1),
      {
        ...batch(2),
        items: batch(2).items.map((item) => ({
          ...item,
          barcode: 'barcode-1',
        })),
      },
    ]));
  it('serializes different barcodes even across coordinator objects sharing a mutex', async () => {
    const other = new ExpirationsWriteCoordinator(mutex, {
      batchUpdate: write,
    });
    const release = gate();
    write.mockReturnValueOnce(release.wait.then(() => result));
    const first = coordinator.batchUpdate(batch(1));
    const second = other.batchUpdate(batch(2));
    await mutex.runExclusive('independent', () => 0);
    expect(write).toHaveBeenCalledTimes(1);
    release.open();
    await Promise.all([first, second]);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('propagates rejection without retry', async () => {
    const error = new Error('failure');
    write.mockRejectedValueOnce(error);
    await expect(coordinator.batchUpdate(batch(1))).rejects.toBe(error);
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('preserves synchronous exceptions', async () => {
    const error = new Error('sync');
    write.mockImplementationOnce(() => {
      throw error;
    });
    await expect(coordinator.batchUpdate(batch(1))).rejects.toBe(error);
  });
  it('preserves business errors and codes', async () => {
    const error = new BusinessException(ERROR_CODE.EMPTY_BATCH, 'empty');
    write.mockRejectedValueOnce(error);
    await expect(
      coordinator.batchUpdate({ ...batch(1), items: [] }),
    ).rejects.toBe(error);
    expect(error.code).toBe(ERROR_CODE.EMPTY_BATCH);
  });
  it('continues after failure and cleans up', async () => {
    write.mockRejectedValueOnce(new Error('failed'));
    const results = await Promise.allSettled(
      [1, 2, 3].map((i) => coordinator.batchUpdate(batch(i))),
    );
    expect(results.map((r) => r.status)).toEqual([
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
    expect(write).toHaveBeenCalledTimes(3);
    expect(mutex.activeKeyCount).toBe(0);
  });
  it('isolates a failing branch', async () => {
    const release = gate();
    write.mockImplementationOnce(async () => {
      await release.wait;
      throw new Error('failed');
    });
    const first = expect(coordinator.batchUpdate(batch(1))).rejects.toThrow(
      'failed',
    );
    expect(await coordinator.batchUpdate(batch(2, 'other'))).toBe(result);
    release.open();
    await first;
  });

  it('uses the shared provider exported through module wiring', async () => {
    const module = await Test.createTestingModule({
      imports: [ExpirationsModule, ConcurrencyModule],
      providers: [
        {
          provide: 'consumer',
          inject: [ExpirationsWriteCoordinator],
          useFactory: (service: ExpirationsWriteCoordinator) => service,
        },
      ],
    })
      .overrideProvider(GOOGLE_SHEETS_CLIENT)
      .useValue({})
      .overrideProvider(ExpirationsRepository)
      .useValue({ batchUpdate: write })
      .compile();
    try {
      const service = module.get<ExpirationsWriteCoordinator>('consumer');
      const pending = service.batchUpdate(batch(1));
      expect(module.get(KeyedMutexService).activeKeyCount).toBe(1);
      expect(await pending).toBe(result);
      expect(write).toHaveBeenCalledTimes(1);
    } finally {
      await module.close();
    }
  });
  it('logs timings and status without payload or error text', async () => {
    await coordinator.batchUpdate(batch(1));
    write.mockRejectedValueOnce(new Error('private-error'));
    await expect(coordinator.batchUpdate(batch(2))).rejects.toThrow();
    for (const [method, success] of [
      ['debug', true],
      ['warn', false],
    ] as const) {
      const message = String(
        vi.mocked(Logger.prototype[method]).mock.calls[0]?.[0],
      );
      expect(message).toContain('success=' + String(success));
      expect(message).toContain('dryRun=true');
      expect(message).toContain('batchSize=1');
      expect(message).toMatch(
        /queueWaitMs=\d+\.\d{2} .*executionMs=\d+\.\d{2} .*totalMs=\d+\.\d{2}/,
      );
      expect(message).not.toMatch(/private-|barcode-/);
    }
  });
});
