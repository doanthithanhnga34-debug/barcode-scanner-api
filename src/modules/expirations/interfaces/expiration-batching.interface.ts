import type {
  ExpirationBatchWriteOptions,
  ExpirationWriteData,
} from './expiration-write.interface.js';

export interface ExpirationEnqueueOptions extends Omit<
  ExpirationBatchWriteOptions,
  'items'
> {
  readonly item: ExpirationWriteData;
}

export type ExpirationWriteAcknowledgement = Pick<
  ExpirationWriteData,
  'requestId' | 'barcode'
> &
  (
    | { readonly dryRun: true; readonly status: 'DRY_RUN_COMPLETED' }
    | { readonly dryRun: false; readonly status: 'BATCH_COMPLETED' }
  );
