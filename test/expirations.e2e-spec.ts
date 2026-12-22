import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';
import { appConfig } from '../src/config/index.js';
import { BusinessException } from '../src/common/exceptions/business.exception.js';
import { GOOGLE_SHEETS_CLIENT } from '../src/infra/google-sheets/google-sheets.constants.js';
import { ExpirationsService } from '../src/modules/expirations/expirations.service.js';

const branchId = '925719';
const path =
  '/' + appConfig.apiPrefix + '/branches/' + branchId + '/expirations';
const body = { barcode: '00123', expiryDate: '2028-02-29' };
const ack = {
  requestId: 'request',
  barcode: body.barcode,
  dryRun: true,
  status: 'DRY_RUN_COMPLETED',
} as const;
const info = {
  ...body,
  productName: 'Example',
  shelfLifeDays: 100,
  remainingDays: 60,
  remainingPercent: 60,
  status: 'NORMAL',
  requiresStockQuantity: false,
  stockAction: 'CLEAR',
} as const;
const preview = vi.fn<ExpirationsService['preview']>();
const save = vi.fn<ExpirationsService['save']>();
let app: INestApplication;
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GOOGLE_SHEETS_CLIENT)
    .useValue({})
    .overrideProvider(ExpirationsService)
    .useValue({ preview, save })
    .compile();
  app = module.createNestApplication({ logger: false });
  setupApp(app);
  await app.init();
});
afterAll(async () => {
  await app.close();
});
beforeEach(() => {
  preview.mockReset().mockResolvedValue(info);
  save.mockReset().mockResolvedValue(ack);
});
const post = (url = path) => request(app.getHttpServer()).post(url);
function assertInvalid(response: unknown, url: string) {
  expect(response).toEqual({
    success: false,
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message: 'Validation failed',
    errors: expect.arrayContaining([expect.any(String)]),
    path: url,
    timestamp: expect.any(String),
  });
  expect(preview).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
}
describe.each(['', '/preview'])('expiration HTTP %s', (suffix) => {
  const url = path + suffix;
  const method = suffix ? preview : save;
  it('uses exactly one success envelope and the configured prefix', async () => {
    const res = await post(url).send(body).expect(200);
    expect(res.body).toEqual({
      success: true,
      data: suffix ? info : ack,
      timestamp: expect.any(String),
    });
    expect(method).toHaveBeenCalledExactlyOnceWith({ branchId, ...body });
    expect(suffix ? save : preview).not.toHaveBeenCalled();
  });
  it.each(['000123', 'SP000019', ' 8809143459483 '])(
    'preserves barcode %s',
    async (barcode) => {
      await post(url)
        .send({ ...body, barcode })
        .expect(200);
      expect(method).toHaveBeenCalledWith({
        ...body,
        branchId,
        barcode: barcode.trim(),
      });
    },
  );
  it.each(['ABC123', '123', '1234567', '%20'])(
    'rejects branch ID %s',
    async (id) => {
      const invalid = url.replace(branchId, id);
      assertInvalid((await post(invalid).send(body).expect(400)).body, invalid);
    },
  );
  it('returns 404 for missing branch segment', async () => {
    await post(url.replace(branchId, '')).send(body).expect(404);
  });
  it.each([
    { expiryDate: body.expiryDate },
    { barcode: body.barcode },
    { ...body, barcode: '' },
    { ...body, barcode: '   ' },
    { ...body, barcode: 123 },
    { ...body, barcode: null },
    { ...body, expiryDate: '01/01/2027' },
    { ...body, expiryDate: '2027-04-31' },
    { ...body, expiryDate: '2027-02-29' },
    { ...body, expiryDate: 123 },
    { ...body, expiryDate: '2027-01-01T00:00:00Z' },
  ])('rejects %j', async (value) => {
    assertInvalid((await post(url).send(value).expect(400)).body, url);
  });
  it('rejects arrays', async () => {
    assertInvalid((await post(url).send([body]).expect(400)).body, url);
  });
  it.each([
    'spreadsheetId',
    'sheetName',
    'rowNumber',
    'productName',
    'shelfLifeDays',
    'remainingDays',
    'remainingPercent',
    'remainingPercentage',
    'requireStock',
    'requiresStockQuantity',
    'stockAction',
    'status',
    'updatedAt',
    'scannedAt',
    'requestId',
    'branchId',
    'dryRun',
    'unexpected',
  ])('rejects extra %s', async (key) => {
    const res = await post(url)
      .send({ ...body, [key]: key === 'dryRun' ? false : 'secret-value' })
      .expect(400);
    assertInvalid(res.body, url);
    expect(res.text).not.toContain('secret-value');
  });
  it.each(['BRANCH_NOT_FOUND', 'PRODUCT_NOT_FOUND'] as const)(
    'preserves %s',
    async (code) => {
      method.mockRejectedValueOnce(new BusinessException(code, 'missing', 404));
      const res = await post(url).send(body).expect(404);
      expect(res.body).toMatchObject({ code, path: url, success: false });
    },
  );
});
it('rejects stock on preview', async () => {
  const url = path + '/preview';
  assertInvalid(
    (
      await post(url)
        .send({ ...body, stockQuantity: 0 })
        .expect(400)
    ).body,
    url,
  );
});
it.each([0, 15])('forwards valid stock %i', async (stockQuantity) => {
  await post()
    .send({ ...body, stockQuantity })
    .expect(200);
  expect(save).toHaveBeenCalledExactlyOnceWith({
    ...body,
    branchId,
    stockQuantity,
  });
});
it.each([null, -1, 1.5, '15', true, {}, []])(
  'rejects stock %j',
  async (stockQuantity) => {
    assertInvalid(
      (
        await post()
          .send({ ...body, stockQuantity })
          .expect(400)
      ).body,
      path,
    );
  },
);
it('rejects malformed JSON before save', async () => {
  await post().type('json').send('{"barcode":').expect(400);
  expect(save).not.toHaveBeenCalled();
});
it.each([
  ['STOCK_QUANTITY_REQUIRED', 400],
  ['OUTPUT_BARCODE_NOT_FOUND', 404],
  ['DUPLICATE_OUTPUT_BARCODE', 409],
  ['OUTPUT_ROW_MISMATCH', 409],
  ['QUEUE_CAPACITY_EXCEEDED', 503],
  ['BATCHING_SHUTTING_DOWN', 503],
  ['BATCHING_SHUTDOWN_TIMEOUT', 503],
  ['EXPIRATION_WRITE_UNAVAILABLE', 503],
  ['EXPIRATION_BATCH_FAILED', 500],
] as const)('preserves %s and strips query strings', async (code, status) => {
  save.mockRejectedValueOnce(new BusinessException(code, 'example', status));
  const res = await post(path + '?source=test')
    .send(body)
    .expect(status);
  expect(res.body).toEqual({
    success: false,
    code,
    statusCode: status,
    message: status >= 500 ? 'Internal server error' : 'example',
    path,
    timestamp: expect.any(String),
  });
});
it('sanitizes unexpected errors', async () => {
  save.mockRejectedValueOnce(new Error('secret-value'));
  const res = await post().send(body).expect(500);
  expect(res.body).toEqual({
    success: false,
    code: 'INTERNAL_SERVER_ERROR',
    statusCode: 500,
    message: 'Internal server error',
    path,
    timestamp: expect.any(String),
  });
});
it('waits for real-write acknowledgement', async () => {
  let started!: () => void;
  let finish!: () => void;
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const data = { ...ack, status: 'BATCH_COMPLETED', dryRun: false } as const;
  save.mockImplementationOnce(async () => {
    started();
    await wait;
    return data;
  });
  const done = vi.fn();
  const pending = post()
    .send(body)
    .expect(200)
    .then((res) => {
      done();
      return res;
    });
  await entered;
  expect(done).not.toHaveBeenCalled();
  finish();
  expect((await pending).body).toMatchObject({ data });
});
