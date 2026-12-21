import { evaluateExpirationPolicy } from '../modules/expirations/policies/expiration.policy.js';

import { validateStockQuantity } from '../modules/expirations/validators/stock-quantity.validator.js';

import { BusinessException } from '../common/exceptions/business.exception.js';

const referenceDate = '2026-12-21';

const samples = [
  {
    barcode: 'SP001',
    expiryDate: '2027-12-01',
    shelfLifeDays: 360,
    stockQuantity: null,
  },
  {
    barcode: 'SP002',
    expiryDate: '2027-06-19',
    shelfLifeDays: 360,
    stockQuantity: 15,
  },
  {
    barcode: 'SP003',
    expiryDate: '2027-06-18',
    shelfLifeDays: 360,
    stockQuantity: null,
  },
  {
    barcode: 'SP004',
    expiryDate: '2026-12-10',
    shelfLifeDays: 360,
    stockQuantity: 0,
  },
  {
    barcode: 'SP005',
    expiryDate: '2027-12-01',
    shelfLifeDays: 360,
    stockQuantity: 50,
  },
  {
    barcode: 'SP006',
    expiryDate: '2027-02-11',
    shelfLifeDays: 360,
    stockQuantity: -5,
  },
  {
    barcode: 'SP007',
    expiryDate: '2027-02-11',
    shelfLifeDays: null,
    stockQuantity: null,
  },
];

const results = samples.map((sample) => {
  const policy = evaluateExpirationPolicy({
    expiryDate: sample.expiryDate,
    shelfLifeDays: sample.shelfLifeDays,
    referenceDate,
  });

  try {
    const stock = validateStockQuantity(policy, sample.stockQuantity);

    return {
      barcode: sample.barcode,
      status: policy.status,
      inputStock: sample.stockQuantity,
      outputStock: stock,
      action: policy.stockAction,
      result: 'SUCCESS',
    };
  } catch (error: unknown) {
    if (!(error instanceof BusinessException)) {
      throw error;
    }

    return {
      barcode: sample.barcode,
      status: policy.status,
      inputStock: sample.stockQuantity,
      outputStock: null,
      action: policy.stockAction,
      result: error.code,
    };
  }
});

console.table(results);
