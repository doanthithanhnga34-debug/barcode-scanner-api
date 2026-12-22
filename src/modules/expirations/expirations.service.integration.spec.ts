import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { MemoryCacheService } from '../../infra/cache/memory-cache.service.js';
import { KeyedMutexService } from '../../infra/concurrency/keyed-mutex.service.js';
import { GOOGLE_SHEETS_CLIENT } from '../../infra/google-sheets/google-sheets.constants.js';
import { GoogleSheetsService } from '../../infra/google-sheets/google-sheets.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { ProductsService } from '../products/products.service.js';
import { ProductsRepository } from '../products/products.repository.js';
import { OutputIndexRepository } from '../output-index/output-index.repository.js';
import { OutputIndexService } from '../output-index/output-index.service.js';
import { EXPIRATION_WRITE_OPTIONS } from './config/expiration-write.config.js';
import { ExpirationsBatchingService } from './expirations-batching.service.js';
import { ExpirationsModule } from './expirations.module.js';
import { ExpirationsRepository } from './expirations.repository.js';
import { ExpirationsService } from './expirations.service.js';

vi.mock('../../config/index.js', () => ({
  googleSheetsConfig: {
    spreadsheets: { database: 'db', output: 'output', test: 'test' },
  },
}));
const write = vi.fn<ExpirationsRepository['batchUpdate']>();
const branch = (id: string) => ({
  id,
  name: id,
  isActive: true,
  productSheetName: 'Products',
  expirySheetName: 'Tab' + id,
});
const request = (barcode: string, branchId = 'A') => ({
  branchId,
  barcode,
  expiryDate: '2027-02-20',
  stockQuantity: 0,
});
const options = {
  spreadsheets: { database: 'db', output: 'output', test: 'test' },
  dryRun: false,
};

describe('Expiration workflow', () => {
  let module: TestingModule;
  let service: ExpirationsService;
  let batching: ExpirationsBatchingService;
  let mutex: KeyedMutexService;
  const tick = () => vi.advanceTimersByTimeAsync(500);
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
    write.mockReset().mockImplementation(async ({ items, dryRun = true }) => ({
      dryRun,
      totalItems: items.length,
      plannedUpdates: items.length,
      plannedInserts: 0,
      totalRanges: 3 * items.length,
      totalUpdatedCells: 0,
      prepareDurationMs: 0,
      mappingDurationMs: 0,
      writeDurationMs: 0,
      durationMs: 0,
    }));
    module = await Test.createTestingModule({
      imports: [ExpirationsModule],
      providers: [
        {
          provide: 'consumer',
          inject: [ExpirationsService],
          useFactory: (app: ExpirationsService) => app,
        },
      ],
    })
      .overrideProvider(GOOGLE_SHEETS_CLIENT)
      .useValue({})
      .overrideProvider(BranchesService)
      .useValue({ findById: branch })
      .overrideProvider(ProductsService)
      .useValue({
        findByBarcode: async (_id: string, barcode: string) => ({
          barcode,
          name: 'Product',
          shelfLifeDays: 100,
          image: null,
        }),
      })
      .overrideProvider(ExpirationsRepository)
      .useValue({ batchUpdate: write })
      .overrideProvider(EXPIRATION_WRITE_OPTIONS)
      .useValue(options)
      .compile();
    service = module.get(ExpirationsService);
    batching = module.get(ExpirationsBatchingService);
    mutex = module.get(KeyedMutexService);
  });
  afterEach(async () => {
    const state = [
      batching.totalPendingItems,
      batching.activeBatchKeyCount,
      batching.inFlightBatchCount,
      mutex.activeKeyCount,
    ];
    await module.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
    expect(state).toEqual([0, 0, 0, 0]);
  });
  it('exports a singleton through the module', () => {
    expect(module.get('consumer')).toBe(service);
  });
  it('groups twenty distinct callers and acknowledges only their own items', async () => {
    const tasks = Array.from({ length: 20 }, (_, i) =>
      service.save(request(String(i))),
    );
    await tick();
    const results = await Promise.all(tasks);
    expect(write).toHaveBeenCalledTimes(1);
    const items = write.mock.calls[0]?.[0].items;
    expect(items).toHaveLength(20);
    expect(new Set(results.map((r) => r.requestId)).size).toBe(20);
    results.forEach((r, i) =>
      expect(r).toEqual({
        barcode: String(i),
        requestId: items?.[i]?.requestId,
        status: 'BATCH_COMPLETED',
        dryRun: false,
      }),
    );
  });
  it('separates all seven branches', async () => {
    const tasks = Array.from({ length: 21 }, (_, i) =>
      service.save(request(String(i), String(i % 7))),
    );
    await tick();
    await Promise.all(tasks);
    expect(write).toHaveBeenCalledTimes(7);
    for (const [batch] of write.mock.calls) {
      expect(batch.items).toHaveLength(3);
      for (const item of batch.items)
        expect(batch.sheetName).toBe('Tab' + String(Number(item.barcode) % 7));
    }
  });
  it('isolates invalid stock before enqueue', async () => {
    const spy = vi.spyOn(batching, 'enqueue');
    const outcomes = Promise.allSettled([
      service.save(request('1')),
      service.save({ ...request('bad'), stockQuantity: -1 }),
      service.save(request('2')),
    ]);
    await tick();
    expect((await outcomes).map((r) => r.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
    ]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[0].items.map((i) => i.barcode)).toEqual([
      '1',
      '2',
    ]);
  });
  it('splits duplicate barcodes in FIFO order', async () => {
    const tasks = [1, 2, 3].map((stockQuantity) =>
      service.save({ ...request('same'), stockQuantity }),
    );
    await tick();
    await Promise.all(tasks);
    expect(
      write.mock.calls.map(([b]) => b.items.map((i) => i.stockQuantity)),
    ).toEqual([[1], [2], [3]]);
  });
  it('propagates batch failure without retry or leaked state', async () => {
    write.mockRejectedValueOnce(new Error('private'));
    const results = Promise.allSettled([
      service.save(request('1')),
      service.save(request('2')),
    ]);
    await tick();
    for (const entry of await results)
      expect(entry).toMatchObject({
        status: 'rejected',
        reason: { code: 'EXPIRATION_BATCH_FAILED' },
      });
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('clears normal stock and keeps zero in a shared batch', async () => {
    const tasks = [
      service.save({
        ...request('1'),
        expiryDate: '2027-03-01',
        stockQuantity: 12,
      }),
      service.save(request('2')),
    ];
    await tick();
    await Promise.all(tasks);
    expect(write.mock.calls[0]?.[0].items.map((i) => i.stockQuantity)).toEqual([
      null,
      0,
    ]);
  });
  it('waits for the write and queues a later batch', async () => {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const implementation = write.getMockImplementation();
    if (!implementation) throw new Error('Missing fake');
    write.mockImplementationOnce(async (input) => {
      await wait;
      return implementation(input);
    });
    const done = vi.fn();
    const first = service.save(request('1')).then(done);
    await tick();
    const second = service.save(request('2'));
    await tick();
    expect(batching.inFlightBatchCount).toBe(2);
    expect(write).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second]);
    expect(done).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(2);
  });
  it('keeps dry runs server-controlled', async () => {
    const dry = new ExpirationsService(
      module.get(BranchesService),
      module.get(ProductsService),
      batching,
      { ...options, dryRun: true },
    );
    const forged = { ...request('1'), dryRun: false, spreadsheetId: 'output' };
    const task = dry.save(forged);
    await tick();
    expect(await task).toMatchObject({
      status: 'DRY_RUN_COMPLETED',
      dryRun: true,
    });
    expect(write.mock.calls[0]?.[0]).toMatchObject({
      spreadsheetId: 'test',
      dryRun: true,
    });
  });

  it.each([
    [100, '2027-02-20', 0],
    [100, '2027-02-21', ''],
    [null, '2026-12-31', ''],
    [null, '2027-01-01', ''],
  ] as const)(
    'reads OUTPUT shelf life %s and writes only TEST C/H/J on %s',
    async (life, expiryDate, expected) => {
      // Exercise both real repositories with different row numbers and shelf lives.
      const sheets = module.get(GoogleSheetsService);
      const read = vi
        .spyOn(sheets, 'batchGetValues')
        .mockImplementation(async ({ spreadsheetId, ranges }) => {
          if (spreadsheetId === 'db')
            return [
              { range: 'D2:E', values: [['001', 'Trusted']] },
              { range: 'S2:S', values: [] },
            ];
          if (spreadsheetId === 'output')
            return [
              { range: 'A2:A', values: [['001']] },
              { range: 'D2:D', values: [[life]] },
            ];
          expect(spreadsheetId).toBe('test');
          if (ranges.length === 1) {
            expect(ranges).toEqual(["'TabA'!A4"]);
            return [{ range: 'A4', values: [['001']] }];
          }
          return [
            { range: 'A2:A', values: [['other'], [], ['001']] },
            { range: 'D2:D', values: [[1], [], [300]] },
          ];
        });
      const update = vi
        .spyOn(sheets, 'batchUpdateValues')
        .mockResolvedValue({
          dryRun: false,
          totalRanges: 3,
          totalUpdatedCells: 3,
          durationMs: 0,
        });
      const cache = new MemoryCacheService();
      const index = new OutputIndexService(
        new OutputIndexRepository(sheets),
        cache,
      );
      const branches = module.get(BranchesService);
      const products = new ProductsService(
        branches,
        new ProductsRepository(sheets, index),
        cache,
      );
      const repository = new ExpirationsRepository(sheets, index);
      write.mockImplementation((input) => repository.batchUpdate(input));
      const real = new ExpirationsService(
        branches,
        products,
        batching,
        options,
      );
      const input = {
        ...request('001'),
        expiryDate,
        stockQuantity: expected === 0 ? 0 : 15,
      };
      expect((await real.preview(input)).shelfLifeDays).toBe(life);
      expect(update).not.toHaveBeenCalled();
      expect(batching.totalPendingItems).toBe(0);
      const task = real.save(input);
      await tick();
      await task;
      expect(read.mock.calls.map(([r]) => r.spreadsheetId)).toEqual([
        'db',
        'output',
        'test',
        'test',
      ]);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0]?.[0]).toEqual({
        spreadsheetId: 'test',
        dryRun: false,
        valueInputOption: 'RAW',
        data: [
          { range: "'TabA'!C4", values: [[expect.any(Number)]] },
          { range: "'TabA'!H4", values: [[expect.any(Number)]] },
          { range: "'TabA'!J4", values: [[expected]] },
        ],
      });
    },
  );
});
