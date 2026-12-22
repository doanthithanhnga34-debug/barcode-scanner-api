import type { ExpirationPolicyResult } from './expiration.interface.js';

export interface ExpirationPreviewResult extends ExpirationPolicyResult {
  readonly barcode: string;
  readonly productName: string;
}
