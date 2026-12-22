export interface ExpirationWriteItem {
  readonly requestId: string;

  readonly barcode: string;

  readonly productName: string;

  readonly expiryDate: string;

  readonly stockQuantity: number | null;

  readonly scannedAt: string;

  readonly rowNumber: number;

  readonly operation: 'INSERT' | 'UPDATE';
}

export interface ExpirationWriteData {
  readonly requestId: string;
  readonly barcode: string;
  readonly productName: string;
  readonly expiryDate: string;
  readonly stockQuantity: number | null;
  readonly scannedAt: string;
}

export interface ExpirationWriteItem extends ExpirationWriteData {
  readonly rowNumber: number;
  readonly operation: 'INSERT' | 'UPDATE';
}

export interface ExpirationBatchWriteOptions {
  readonly spreadsheetId: string;
  readonly sheetName: string;
  readonly items: readonly ExpirationWriteData[];
  readonly dryRun?: boolean;
}

export interface ExpirationBatchWriteResult {
  readonly dryRun: boolean;

  readonly totalItems: number;

  readonly plannedUpdates: number;

  readonly plannedInserts: number;

  readonly totalRanges: number;

  readonly totalUpdatedCells: number;

  readonly prepareDurationMs: number;

  readonly mappingDurationMs: number;

  readonly writeDurationMs: number;

  readonly durationMs: number;
}
