import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import type { Product } from '../products/interfaces/product.interface.js';
import type { ExpirationWriteOptions } from './config/expiration-write.config.js';
import type {
  ExpirationEnqueueOptions,
  ExpirationWriteAcknowledgement,
} from './interfaces/expiration-batching.interface.js';
import { ExpirationsService } from './expirations.service.js';

const branch = {
  id: '925719',
  name: 'Display',
  productSheetName: 'Catalog',
  expirySheetName: 'Target',
  isActive: true,
};
const product: Product = {
  barcode: '001',
  name: 'Trusted',
  image: null,
  shelfLifeDays: 100,
};
const base = { branchId: branch.id, barcode: '001', expiryDate: '2027-02-20' };
const sheets = { database: 'db', output: 'output', test: 'test' };
const instant = '2026-12-31T17:00:00.000Z';
const today = '2027-01-01';
const yesterday = '2026-12-31';
const tomorrow = '2027-01-02';
const normal = '2027-02-21';

describe('ExpirationsService', () => {
  const findById = vi.fn<(id: string) => typeof branch>();
  const findByBarcode =
    vi.fn<(id: string, barcode: string) => Promise<Product>>();
  const enqueue =
    vi.fn<
      (
        input: ExpirationEnqueueOptions,
      ) => Promise<ExpirationWriteAcknowledgement>
    >();
  function create(
    options: ExpirationWriteOptions = { spreadsheets: sheets, dryRun: true },
  ) {
    return new ExpirationsService(
      { findById },
      { findByBarcode },
      { enqueue },
      options,
    );
  }
  const service = create();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(instant));
    findById.mockReset().mockReturnValue(branch);
    findByBarcode.mockReset().mockResolvedValue(product);
    enqueue.mockReset().mockImplementation(({ item, dryRun }) => {
      const id = { barcode: item.barcode, requestId: item.requestId };
      return Promise.resolve(
        dryRun
          ? { ...id, dryRun: true, status: 'DRY_RUN_COMPLETED' }
          : { ...id, dryRun: false, status: 'BATCH_COMPLETED' },
      );
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const sent = () => enqueue.mock.calls[0]?.[0];

  it.each([
    [normal, 51, 'NORMAL', false],
    [base.expiryDate, 50, 'NEAR_EXPIRY', true],
    [tomorrow, 1, 'NEAR_EXPIRY', true],
    [today, 0, 'EXPIRES_TODAY', true],
    [yesterday, -1, 'EXPIRED', true],
    ['2027-05-01', 120, 'NORMAL', false],
  ] as const)(
    'previews %s without writing',
    async (expiryDate, remainingDays, status, requiresStockQuantity) => {
      expect(await service.preview({ ...base, expiryDate })).toEqual({
        barcode: '001',
        productName: 'Trusted',
        expiryDate,
        shelfLifeDays: 100,
        remainingDays,
        remainingPercent: remainingDays,
        status,
        requiresStockQuantity,
        stockAction: requiresStockQuantity ? 'UPDATE' : 'CLEAR',
      });
      expect(findByBarcode).toHaveBeenCalledTimes(1);
      expect(enqueue).not.toHaveBeenCalled();
    },
  );
  it.each([null, 0, -1, 2.5, NaN, Infinity])(
    'treats invalid shelf life %s as unknown',
    async (shelfLifeDays) => {
      findByBarcode.mockResolvedValue({ ...product, shelfLifeDays });
      expect(await service.preview(base)).toMatchObject({
        status: 'UNKNOWN',
        shelfLifeDays: null,
        remainingPercent: null,
        remainingDays: 50,
        requiresStockQuantity: false,
        stockAction: 'CLEAR',
      });
      expect(enqueue).not.toHaveBeenCalled();
    },
  );
  it.each([
    [yesterday, -1],
    [today, 0],
    [tomorrow, 1],
  ] as const)(
    'allows missing shelf life on %s',
    async (expiryDate, remainingDays) => {
      findByBarcode.mockResolvedValue({ ...product, shelfLifeDays: null });
      expect(await service.preview({ ...base, expiryDate })).toMatchObject({
        status: 'UNKNOWN',
        remainingDays,
        remainingPercent: null,
        stockAction: 'CLEAR',
        requiresStockQuantity: false,
      });
      await service.save({ ...base, expiryDate });
      expect(sent()?.item.stockQuantity).toBeNull();
    },
  );
  it('clears supplied stock with unknown shelf life', async () => {
    findByBarcode.mockResolvedValue({ ...product, shelfLifeDays: null });
    await service.save({ ...base, stockQuantity: 12 });
    expect(sent()?.item.stockQuantity).toBeNull();
  });
  it.each(['preview', 'save'] as const)(
    '%s rejects missing branch before product lookup',
    async (method) => {
      const error = new BusinessException('BRANCH_NOT_FOUND', 'missing', 404);
      findById.mockImplementationOnce(() => {
        throw error;
      });
      await expect(service[method](base)).rejects.toBe(error);
      expect(findByBarcode).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
    },
  );
  it.each(['preview', 'save'] as const)(
    '%s propagates missing product',
    async (method) => {
      const error = new BusinessException('PRODUCT_NOT_FOUND', 'missing', 404);
      findByBarcode.mockRejectedValueOnce(error);
      await expect(service[method](base)).rejects.toBe(error);
      expect(enqueue).not.toHaveBeenCalled();
    },
  );
  describe.each(['preview', 'save'] as const)('%s validation', (method) => {
    it.each([
      '2027-02-29',
      '2027-04-31',
      '2027-00-01',
      '2027-13-02',
      '01/01/2027',
      '2027-01-02T00:00:00Z',
      '',
    ])('rejects %s', async (expiryDate) => {
      await expect(
        service[method]({ ...base, expiryDate }),
      ).rejects.toMatchObject({ code: 'INVALID_EXPIRY_DATE' });
      expect(findByBarcode).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
    });
    it.each(['', '   '])('rejects empty barcode "%s"', async (barcode) => {
      await expect(service[method]({ ...base, barcode })).rejects.toMatchObject(
        { code: 'INVALID_BARCODE' },
      );
      expect(enqueue).not.toHaveBeenCalled();
    });
    it('rejects blank branch IDs', async () => {
      await expect(
        service[method]({ ...base, branchId: ' ' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(enqueue).not.toHaveBeenCalled();
    });
    it('trims without losing leading zeros', async () => {
      await service[method]({
        ...base,
        barcode: ' 001 ',
        branchId: ' 925719 ',
        expiryDate: normal,
      });
      expect(findById).toHaveBeenCalledWith('925719');
      expect(findByBarcode).toHaveBeenCalledWith(branch.id, '001');
    });
  });
  it.each([undefined, null, 0, 15])(
    'clears NORMAL stock %s',
    async (stockQuantity) => {
      await service.save({ ...base, expiryDate: normal, stockQuantity });
      expect(sent()?.item.stockQuantity).toBeNull();
    },
  );
  it.each([
    [base.expiryDate, 15],
    [tomorrow, 12],
    [today, 1],
    [yesterday, 0],
    [base.expiryDate, 0],
  ] as const)(
    'saves %s stock %s without preview',
    async (expiryDate, stockQuantity) => {
      await service.save({ ...base, expiryDate, stockQuantity });
      expect(sent()?.item).toMatchObject({ expiryDate, stockQuantity });
      expect(findByBarcode).toHaveBeenCalledTimes(1);
      expect(enqueue).toHaveBeenCalledTimes(1);
    },
  );
  it.each([undefined, null])(
    'requires stock at 50 percent: %s',
    async (stockQuantity) => {
      await expect(
        service.save({ ...base, stockQuantity }),
      ).rejects.toMatchObject({ code: 'STOCK_QUANTITY_REQUIRED' });
      expect(enqueue).not.toHaveBeenCalled();
    },
  );
  it.each([
    -1,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '15',
  ])('rejects invalid stock %s even on CLEAR', async (stockQuantity) => {
    for (const expiryDate of [normal, today]) {
      const input = { ...base, expiryDate, stockQuantity };
      await expect(
        service.save(input as Parameters<ExpirationsService['save']>[0]),
      ).rejects.toMatchObject({ code: 'INVALID_STOCK_QUANTITY' });
    }
    expect(enqueue).not.toHaveBeenCalled();
  });
  it('recalculates on save after midnight', async () => {
    const input = { ...base, expiryDate: normal };
    expect((await service.preview(input)).status).toBe('NORMAL');
    vi.advanceTimersByTime(86400000);
    await expect(service.save(input)).rejects.toMatchObject({
      code: 'STOCK_QUANTITY_REQUIRED',
    });
    expect(findByBarcode).toHaveBeenCalledTimes(2);
    expect(enqueue).not.toHaveBeenCalled();
  });
  it('uses one instant even when lookup crosses Vietnam midnight', async () => {
    vi.setSystemTime(new Date('2026-12-31T16:59:59.999Z'));
    const pending = service.save({ ...base, stockQuantity: 15 });
    vi.advanceTimersByTime(1);
    await pending;
    expect(sent()?.item).toMatchObject({
      stockQuantity: null,
      scannedAt: '2026-12-31T16:59:59.999Z',
    });
    expect((await service.preview(base)).remainingDays).toBe(50);
  });
  it('accepts a leap day', async () => {
    vi.setSystemTime(new Date('2028-02-28T00:00:00Z'));
    expect(
      (await service.preview({ ...base, expiryDate: '2028-02-29' }))
        .remainingDays,
    ).toBe(1);
  });
  it.each([
    [999, 'NORMAL'],
    [1001, 'NEAR_EXPIRY'],
  ] as const)(
    'compares unrounded percentage for %i days',
    async (shelfLifeDays, status) => {
      findByBarcode.mockResolvedValue({ ...product, shelfLifeDays });
      const preview = await service.preview({
        ...base,
        expiryDate: '2028-05-15',
      });
      expect(preview.status).toBe(status);
      expect(preview.remainingPercent).toBe((500 / shelfLifeDays) * 100);
    },
  );
  it('ignores forged product, policy, timestamp and destination data', async () => {
    const forged = {
      ...base,
      stockQuantity: 0,
      requestId: 'fake',
      productName: 'fake',
      shelfLifeDays: 1,
      remainingDays: 99,
      remainingPercent: 99,
      status: 'NORMAL',
      stockAction: 'CLEAR',
      requiresStockQuantity: false,
      spreadsheetId: 'output',
      sheetName: 'fake',
      rowNumber: 7,
      scannedAt: 'fake',
      updatedAt: 'fake',
      dryRun: false,
    };
    expect(await service.preview(forged)).toMatchObject({
      productName: 'Trusted',
      status: 'NEAR_EXPIRY',
      remainingPercent: 50,
    });
    const ack = await service.save(forged);
    expect(sent()).toEqual({
      spreadsheetId: 'test',
      sheetName: 'Target',
      dryRun: true,
      item: {
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        barcode: '001',
        productName: 'Trusted',
        expiryDate: base.expiryDate,
        stockQuantity: 0,
        scannedAt: instant,
      },
    });
    expect(ack).toEqual({
      requestId: sent()?.item.requestId,
      barcode: '001',
      dryRun: true,
      status: 'DRY_RUN_COMPLETED',
    });
  });
  it.each(['db', 'output', ' output ', '', undefined])(
    'refuses unsafe TEST target %s',
    async (test) => {
      const app = create({ spreadsheets: { ...sheets, test }, dryRun: false });
      await app.preview(base);
      await expect(
        app.save({ ...base, stockQuantity: 1 }),
      ).rejects.toMatchObject({ code: 'EXPIRATION_WRITE_UNAVAILABLE' });
      expect(enqueue).not.toHaveBeenCalled();
    },
  );
  it('returns the actual write acknowledgement only after settlement', async () => {
    let finish!: (ack: ExpirationWriteAcknowledgement) => void;
    const pending = new Promise<ExpirationWriteAcknowledgement>((resolve) => {
      finish = resolve;
    });
    enqueue.mockReturnValueOnce(pending);
    const done = vi.fn();
    const task = create({ spreadsheets: sheets, dryRun: false })
      .save({ ...base, stockQuantity: 0 })
      .then((ack) => {
        done();
        return ack;
      });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).not.toHaveBeenCalled();
    const ack = {
      requestId: sent()?.item.requestId ?? '',
      barcode: '001',
      dryRun: false,
      status: 'BATCH_COMPLETED',
    } as const;
    finish(ack);
    expect(await task).toBe(ack);
  });
  it.each([
    'QUEUE_CAPACITY_EXCEEDED',
    'BATCHING_SHUTTING_DOWN',
    'BATCHING_SHUTDOWN_TIMEOUT',
    'EXPIRATION_BATCH_FAILED',
    'OUTPUT_BARCODE_NOT_FOUND',
    'DUPLICATE_OUTPUT_BARCODE',
    'OUTPUT_ROW_MISMATCH',
  ] as const)('preserves %s without retry', async (code) => {
    const error = new BusinessException(code, 'failed');
    enqueue.mockRejectedValueOnce(error);
    await expect(service.save({ ...base, stockQuantity: 0 })).rejects.toBe(
      error,
    );
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
