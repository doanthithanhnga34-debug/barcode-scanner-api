import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';
import { appConfig } from '../src/config/index.js';
import { GOOGLE_SHEETS_CLIENT } from '../src/infra/google-sheets/google-sheets.constants.js';
import { KeyedMutexService } from '../src/infra/concurrency/keyed-mutex.service.js';
import { BranchesService } from '../src/modules/branches/branches.service.js';
import { ProductsService } from '../src/modules/products/products.service.js';
import { BATCHING_OPTIONS } from '../src/modules/expirations/config/expiration-batching.config.js';
import { EXPIRATION_WRITE_OPTIONS } from '../src/modules/expirations/config/expiration-write.config.js';
import { ExpirationsBatchingService } from '../src/modules/expirations/expirations-batching.service.js';
import { ExpirationsRepository } from '../src/modules/expirations/expirations.repository.js';

const path = '/' + appConfig.apiPrefix + '/branches/925719/expirations';
const near = { barcode: 'SP000019', expiryDate: '2027-02-20' };
const write = vi.fn<ExpirationsRepository['batchUpdate']>();
let app: INestApplication;
let batching: ExpirationsBatchingService;
let mutex: KeyedMutexService;

async function start(maxBatchSize = 1) {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GOOGLE_SHEETS_CLIENT)
    .useValue({})
    .overrideProvider(BranchesService)
    .useValue({
      findById: (id: string) => ({ id, expirySheetName: 'Branch ' + id }),
    })
    .overrideProvider(ProductsService)
    .useValue({
      findByBarcode: async (_id: string, barcode: string) => ({
        barcode,
        name: 'Fixture',
        image: null,
        shelfLifeDays: barcode === 'unknown' ? null : 100,
      }),
    })
    .overrideProvider(ExpirationsRepository)
    .useValue({ batchUpdate: write })
    .overrideProvider(EXPIRATION_WRITE_OPTIONS)
    .useValue({
      spreadsheets: { database: 'database', output: 'output', test: 'test' },
      dryRun: true,
    })
    .overrideProvider(BATCHING_OPTIONS)
    .useValue({ maxBatchSize, batchWindowMs: 10000 })
    .compile();
  app = module.createNestApplication({ logger: false });
  setupApp(app);
  await app.init();
  batching = app.get(ExpirationsBatchingService);
  mutex = app.get(KeyedMutexService);
}
const post = (url = path) => request(app.getHttpServer()).post(url);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-01T08:00:00.000Z'));
  write
    .mockReset()
    .mockImplementation(async ({ items, dryRun = true }) => ({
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
    }));
});
afterEach(async () => {
  const state = [
    batching.totalPendingItems,
    batching.activeBatchKeyCount,
    batching.inFlightBatchCount,
    mutex.activeKeyCount,
  ];
  await app.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
  expect(state).toEqual([0, 0, 0, 0]);
});

describe('Expiration HTTP pipeline', () => {
  it.each([
    ['001', '2027-03-02', 60, 'NORMAL', false],
    ['001', '2027-02-20', 50, 'NEAR_EXPIRY', true],
    ['001', '2027-01-02', 1, 'NEAR_EXPIRY', true],
    ['001', '2027-01-01', 0, 'EXPIRES_TODAY', true],
    ['001', '2026-12-31', -1, 'EXPIRED', true],
    ['unknown', '2026-12-31', -1, 'UNKNOWN', false],
    ['unknown', '2027-01-01', 0, 'UNKNOWN', false],
    ['unknown', '2027-03-02', 60, 'UNKNOWN', false],
  ] as const)(
    'previews %s on %s without enqueue',
    async (barcode, expiryDate, remainingDays, status, required) => {
      await start();
      const enqueue = vi.spyOn(batching, 'enqueue');
      const response = await post(path + '/preview')
        .send({ barcode, expiryDate })
        .expect(200);
      expect(response.body).toEqual({
        success: true,
        timestamp: '2027-01-01T08:00:00.000Z',
        data: {
          barcode,
          productName: 'Fixture',
          expiryDate,
          shelfLifeDays: status === 'UNKNOWN' ? null : 100,
          remainingDays,
          remainingPercent: status === 'UNKNOWN' ? null : remainingDays,
          status,
          requiresStockQuantity: required,
          stockAction: required ? 'UPDATE' : 'CLEAR',
        },
      });
      expect(enqueue).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    },
  );
  it.each([
    [{ ...near, stockQuantity: 15 }, 15],
    [{ ...near, stockQuantity: 0 }, 0],
    [{ ...near, expiryDate: '2027-01-01', stockQuantity: 0 }, 0],
    [{ ...near, expiryDate: '2026-12-31', stockQuantity: 10 }, 10],
    [{ ...near, expiryDate: '2027-03-02' }, null],
    [{ ...near, expiryDate: '2027-03-02', stockQuantity: 10 }, null],
    [{ barcode: 'unknown', expiryDate: '2026-12-31' }, null],
    [{ barcode: 'unknown', expiryDate: '2027-01-01', stockQuantity: 12 }, null],
  ] as const)('saves %j with validated stock', async (input, expected) => {
    await start();
    const response = await post().send(input).expect(200);
    expect(write).toHaveBeenCalledTimes(1);
    const batch = write.mock.calls[0]?.[0];
    expect(batch).toMatchObject({
      spreadsheetId: 'test',
      sheetName: 'Branch 925719',
      dryRun: true,
      items: [{ barcode: input.barcode, stockQuantity: expected }],
    });
    expect(response.body).toEqual({
      success: true,
      timestamp: '2027-01-01T08:00:00.000Z',
      data: {
        barcode: input.barcode,
        requestId: batch?.items[0]?.requestId,
        dryRun: true,
        status: 'DRY_RUN_COMPLETED',
      },
    });
  });
  it('batches twenty distinct requests and correlates acknowledgements', async () => {
    await start(20);
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        post()
          .send({ ...near, barcode: String(i), stockQuantity: i })
          .expect(200),
      ),
    );
    expect(write).toHaveBeenCalledTimes(1);
    const items = write.mock.calls[0]?.[0].items ?? [];
    expect(items).toHaveLength(20);
    responses.forEach((response, i) => {
      const item = items.find((entry) => entry.barcode === String(i));
      expect(item?.stockQuantity).toBe(i);
      expect(response.body).toMatchObject({
        data: { barcode: String(i), requestId: item?.requestId },
      });
    });
  });
  it('isolates branches', async () => {
    await start(2);
    await Promise.all(
      ['925719', '925711'].flatMap((id) =>
        ['1', '2'].map((barcode) =>
          post(path.replace('925719', id))
            .send({ ...near, barcode, stockQuantity: 1 })
            .expect(200),
        ),
      ),
    );
    expect(write.mock.calls.map(([b]) => b.sheetName).sort()).toEqual([
      'Branch 925711',
      'Branch 925719',
    ]);
  });
  it('keeps invalid HTTP and business input out of a valid batch', async () => {
    await start(2);
    const enqueue = vi.spyOn(batching, 'enqueue');
    const [, bad, missing] = await Promise.all([
      post()
        .send({ ...near, stockQuantity: 1 })
        .expect(200),
      post()
        .send({ ...near, dryRun: false })
        .expect(400),
      post().send(near).expect(400),
      post()
        .send({ ...near, barcode: '2', stockQuantity: 0 })
        .expect(200),
    ]);
    expect(bad.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(missing.body).toMatchObject({ code: 'STOCK_QUANTITY_REQUIRED' });
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('splits repeated barcodes in enqueue order', async () => {
    await start(2);
    const enqueue = vi.spyOn(batching, 'enqueue');
    // Each duplicate dispatches the previous buffer. A distinct last item fills the final batch.
    const pending = [1, 2, 3].map((stockQuantity) =>
      post()
        .send({ ...near, stockQuantity })
        .expect(200)
        .then((res) => res.status),
    );
    await vi.waitFor(() => expect(enqueue).toHaveBeenCalledTimes(3));
    await post()
      .send({ ...near, barcode: 'last', stockQuantity: 4 })
      .expect(200);
    await Promise.all(pending);
    expect(write.mock.calls.map(([b]) => b.items.length)).toEqual([1, 1, 2]);
    expect(write.mock.calls.flatMap(([b]) => b.items)).toEqual(
      enqueue.mock.calls.map(([input]) => input.item),
    );
  });
  it('sanitizes a failed repository batch', async () => {
    await start();
    write.mockRejectedValueOnce(new Error('private'));
    const response = await post()
      .send({ ...near, stockQuantity: 1 })
      .expect(500);
    expect(response.body).toMatchObject({
      code: 'EXPIRATION_BATCH_FAILED',
      message: 'Internal server error',
      path,
    });
    expect(response.text).not.toContain('private');
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('does not acknowledge before the repository completes', async () => {
    await start();
    const original = write.getMockImplementation();
    if (!original) throw new Error('Missing fake');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    write.mockImplementationOnce(async (b) => {
      await gate;
      return original(b);
    });
    const done = vi.fn();
    const task = post()
      .send({ ...near, stockQuantity: 1 })
      .expect(200)
      .then(done);
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(done).not.toHaveBeenCalled();
    expect(mutex.activeKeyCount).toBe(1);
    release();
    await task;
    expect(done).toHaveBeenCalledTimes(1);
  });
});
