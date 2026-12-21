import { evaluateExpirationPolicy } from '../modules/expirations/policies/expiration.policy.js';

const referenceDate = '2026-12-21';

const samples = [
  {
    barcode: 'SP001',
    expiryDate: '2027-12-01',
    shelfLifeDays: 360,
  },
  {
    barcode: 'SP002',
    expiryDate: '2027-06-19',
    shelfLifeDays: 360,
  },
  {
    barcode: 'SP003',
    expiryDate: '2027-06-18',
    shelfLifeDays: 360,
  },
  {
    barcode: '8809143459483',
    expiryDate: '2027-02-11',
    shelfLifeDays: 360,
  },
  {
    barcode: 'SP005',
    expiryDate: '2026-12-21',
    shelfLifeDays: 360,
  },
  {
    barcode: 'SP006',
    expiryDate: '2026-12-10',
    shelfLifeDays: 360,
  },
  {
    barcode: 'SP007',
    expiryDate: '2027-05-10',
    shelfLifeDays: null,
  },
];

const results = samples.map((sample) => {
  const result = evaluateExpirationPolicy({
    expiryDate: sample.expiryDate,
    shelfLifeDays: sample.shelfLifeDays,
    referenceDate,
  });

  return {
    barcode: sample.barcode,
    expiryDate: result.expiryDate,
    shelfLife: result.shelfLifeDays,
    remainingDays: result.remainingDays,
    percent:
      result.remainingPercent !== null
        ? `${result.remainingPercent.toFixed(2)}%`
        : null,
    status: result.status,
    requireStock: result.requiresStockQuantity,
    action: result.stockAction,
  };
});

console.table(results);
