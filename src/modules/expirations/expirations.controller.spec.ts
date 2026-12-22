import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { ExpirationsController } from './expirations.controller.js';
import { ExpirationsService } from './expirations.service.js';
import type { ExpirationWriteAcknowledgement } from './interfaces/expiration-batching.interface.js';

const branchId = '925719';
const body = { barcode: '00123', expiryDate: '2027-02-20' };
const previewResult = {
  ...body,
  productName: 'Example',
  shelfLifeDays: 100,
  remainingDays: 50,
  remainingPercent: 50,
  status: 'NEAR_EXPIRY',
  requiresStockQuantity: true,
  stockAction: 'UPDATE',
} as const;
const ack = {
  barcode: body.barcode,
  requestId: 'request',
  dryRun: true,
  status: 'DRY_RUN_COMPLETED',
} as const;
describe('ExpirationsController', () => {
  const preview = vi.fn<ExpirationsService['preview']>();
  const save = vi.fn<ExpirationsService['save']>();
  const controller = new ExpirationsController({ preview, save });
  beforeEach(() => {
    preview.mockReset().mockResolvedValue(previewResult);
    save.mockReset().mockResolvedValue(ack);
  });
  it('injects the service through Nest', async () => {
    const module = await Test.createTestingModule({
      controllers: [ExpirationsController],
      providers: [{ provide: ExpirationsService, useValue: { preview, save } }],
    }).compile();
    try {
      expect(
        await module.get(ExpirationsController).preview(branchId, body),
      ).toBe(previewResult);
    } finally {
      await module.close();
    }
  });
  describe.each(['preview', 'save'] as const)('%s', (method) => {
    const target = method === 'preview' ? preview : save;
    const other = method === 'preview' ? save : preview;
    const invoke = () => controller[method](branchId, body);
    it.each(['branchId', 'barcode', 'expiryDate'] as const)(
      'forwards %s',
      async (key) => {
        await invoke();
        expect(target.mock.calls[0]?.[0][key]).toBe({ branchId, ...body }[key]);
      },
    );
    it('calls exactly once', async () => {
      await invoke();
      expect(target).toHaveBeenCalledTimes(1);
    });
    it('does not invoke the other method', async () => {
      await invoke();
      expect(other).not.toHaveBeenCalled();
    });
    it('returns the original object', async () => {
      expect(await invoke()).toBe(method === 'preview' ? previewResult : ack);
    });
    it('leaves wrapping to the interceptor', async () => {
      expect(await invoke()).not.toHaveProperty('success');
    });
    it('preserves business errors', async () => {
      const error = new BusinessException('PRODUCT_NOT_FOUND', 'missing', 404);
      target.mockRejectedValueOnce(error);
      await expect(invoke()).rejects.toBe(error);
    });
    it('does not catch unexpected exceptions', async () => {
      const error = new Error('failed');
      target.mockRejectedValueOnce(error);
      await expect(invoke()).rejects.toBe(error);
    });
    it('maps only declared properties', async () => {
      const extra = { ...body, branchId: '999999', dryRun: false };
      await controller[method](branchId, extra);
      expect(target).toHaveBeenCalledWith({ branchId, ...body });
    });
  });
  it.each([0, 15])('preserves stock %i', async (stockQuantity) => {
    await controller.save(branchId, { ...body, stockQuantity });
    expect(save).toHaveBeenCalledWith({ ...body, branchId, stockQuantity });
  });
  it('omits absent stock', async () => {
    await controller.save(branchId, body);
    expect(save.mock.calls[0]?.[0]).not.toHaveProperty('stockQuantity');
  });
  it('waits for the real-write acknowledgement', async () => {
    let finish!: (value: ExpirationWriteAcknowledgement) => void;
    save.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const done = vi.fn();
    const task = controller.save(branchId, body).then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    const actual = {
      ...ack,
      dryRun: false,
      status: 'BATCH_COMPLETED',
    } as const;
    finish(actual);
    await task;
    expect(done).toHaveBeenCalledWith(actual);
  });
});
