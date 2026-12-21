import type {
  ExpirationStatus,
  StockAction,
} from '../constants/expiration.constant.js';

export interface ExpirationPolicyInput {
  readonly expiryDate: string;
  readonly shelfLifeDays: number | null;
  readonly referenceDate?: string;
}

export interface ExpirationPolicyResult {
  readonly expiryDate: string;
  readonly shelfLifeDays: number | null;
  readonly remainingDays: number;
  readonly remainingPercent: number | null;
  readonly status: ExpirationStatus;
  readonly requiresStockQuantity: boolean | null;
  readonly stockAction: StockAction;
}
