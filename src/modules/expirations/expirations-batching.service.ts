import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { ERROR_CODE } from '../../common/constants/error-code.constant.js';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { createMutexKey } from '../../infra/concurrency/keyed-mutex.service.js';
import {
  BATCHING_OPTIONS,
  batchingSchema,
  type BatchingOptions,
} from './config/expiration-batching.config.js';
import { ExpirationsWriteCoordinator } from './expirations-write-coordinator.service.js';
import type {
  ExpirationEnqueueOptions,
  ExpirationWriteAcknowledgement,
} from './interfaces/expiration-batching.interface.js';
import type { ExpirationWriteData } from './interfaces/expiration-write.interface.js';

type FlushReason =
  | 'TIME_WINDOW'
  | 'MAX_BATCH_SIZE'
  | 'BARCODE_CONFLICT'
  | 'REQUEST_ID_CONFLICT'
  | 'MODE_CHANGE'
  | 'SHUTDOWN';

interface Caller {
  item: ExpirationWriteData;
  resolve: (value: ExpirationWriteAcknowledgement) => void;
  reject: (error: BusinessException) => void;
}

interface Batch {
  key: string;
  spreadsheetId: string;
  sheetName: string;
  dryRun: boolean;
  created: number;
  callers: Caller[];
  barcodes: Set<string>;
  requestIds: Set<string>;
  timer?: ReturnType<typeof setTimeout>;
}

@Injectable()
export class ExpirationsBatchingService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(ExpirationsBatchingService.name);
  private readonly options: BatchingOptions;
  // Only one mode can be open per sheet. Changing mode dispatches the older group first.
  private readonly buffers = new Map<string, Batch>();
  private readonly counts = new Map<string, number>();
  private readonly running = new Set<Batch>();
  private total = 0;
  private shutdown?: Promise<void>;
  private drained?: () => void;

  constructor(
    @Inject(ExpirationsWriteCoordinator)
    private readonly coordinator: ExpirationsWriteCoordinator,
    @Inject(BATCHING_OPTIONS) options: BatchingOptions,
  ) {
    this.options = batchingSchema.parse(options);
  }

  get totalPendingItems() {
    return this.total;
  }
  get activeBatchKeyCount() {
    return this.buffers.size;
  }
  get inFlightBatchCount() {
    return this.running.size;
  }
  get isShuttingDown() {
    return this.shutdown !== undefined;
  }

  async enqueue({
    spreadsheetId,
    sheetName,
    item,
    dryRun = true,
  }: ExpirationEnqueueOptions): Promise<ExpirationWriteAcknowledgement> {
    if (this.shutdown)
      throw new BusinessException(
        ERROR_CODE.BATCHING_SHUTTING_DOWN,
        'Application is shutting down',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const key = createMutexKey(spreadsheetId, sheetName);
    const count = this.counts.get(key) ?? 0;
    if (
      count >= this.options.maxPendingItemsPerKey ||
      this.total >= this.options.maxPendingItemsTotal
    ) {
      throw new BusinessException(
        ERROR_CODE.QUEUE_CAPACITY_EXCEEDED,
        'Write queue is full',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const snapshot = { ...item };
    const barcode = snapshot.barcode.trim();
    let batch = this.buffers.get(key);
    if (batch) {
      const reason = this.conflict(batch, dryRun, barcode, snapshot.requestId);
      if (reason) {
        this.flush(batch, reason);
        batch = undefined;
      }
    }
    if (!batch) {
      batch = {
        key,
        spreadsheetId,
        sheetName,
        dryRun,
        created: performance.now(),
        callers: [],
        barcodes: new Set(),
        requestIds: new Set(),
      };
      this.buffers.set(key, batch);
      const current = batch;
      batch.timer = setTimeout(
        () => this.flush(current, 'TIME_WINDOW'),
        this.options.batchWindowMs,
      );
    }
    this.total++;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    batch.barcodes.add(barcode);
    batch.requestIds.add(snapshot.requestId);
    const target = batch;
    return new Promise<ExpirationWriteAcknowledgement>((resolve, reject) => {
      target.callers.push({ item: snapshot, resolve, reject });
      if (target.callers.length === this.options.maxBatchSize)
        this.flush(target, 'MAX_BATCH_SIZE');
    });
  }

  private conflict(
    batch: Batch,
    mode: boolean,
    barcode: string,
    id: string,
  ): FlushReason | undefined {
    if (batch.dryRun !== mode) return 'MODE_CHANGE';
    if (batch.barcodes.has(barcode)) return 'BARCODE_CONFLICT';
    if (batch.requestIds.has(id)) return 'REQUEST_ID_CONFLICT';
    return undefined;
  }

  private flush(batch: Batch, reason: FlushReason): void {
    // A stale timer must never detach a newer buffer for this sheet.
    if (this.buffers.get(batch.key) !== batch || !batch.callers.length) return;
    clearTimeout(batch.timer);
    this.buffers.delete(batch.key);
    batch.barcodes.clear();
    batch.requestIds.clear();
    this.running.add(batch);
    // Dispatch synchronously up to the coordinator call to preserve FIFO.
    void this.dispatch(batch, reason);
  }

  private async dispatch(batch: Batch, reason: FlushReason): Promise<void> {
    const { spreadsheetId, sheetName, dryRun, callers, key } = batch;
    const size = callers.length;
    const start = performance.now();
    let success = false;
    try {
      const result = await this.coordinator.batchUpdate({
        spreadsheetId,
        sheetName,
        dryRun,
        items: callers.map((c) => c.item),
      });
      if (result.dryRun !== dryRun)
        throw new Error('Unexpected execution mode');
      success = true;
      for (const { item, resolve } of callers) {
        const identity = { requestId: item.requestId, barcode: item.barcode };
        resolve(
          result.dryRun
            ? { ...identity, dryRun: true, status: 'DRY_RUN_COMPLETED' }
            : { ...identity, dryRun: false, status: 'BATCH_COMPLETED' },
        );
      }
    } catch (error: unknown) {
      // A repository error can identify another caller's barcode.
      for (const caller of callers) {
        caller.reject(
          size === 1 && error instanceof BusinessException
            ? error
            : new BusinessException(
                ERROR_CODE.EXPIRATION_BATCH_FAILED,
                'Batch completion could not be confirmed',
                HttpStatus.INTERNAL_SERVER_ERROR,
              ),
        );
      }
    } finally {
      callers.length = 0;
      this.running.delete(batch);
      this.total -= size;
      const remaining = (this.counts.get(key) ?? 0) - size;
      if (remaining > 0) this.counts.set(key, remaining);
      else this.counts.delete(key);
      if (!this.running.size) this.drained?.();
      const message = [
        'Expiration batch',
        `sheet=${JSON.stringify(sheetName)}`,
        `dryRun=${dryRun}`,
        `batchSize=${size}`,
        `flushReason=${reason}`,
        `success=${success}`,
        `batchingWaitMs=${(start - batch.created).toFixed(2)}`,
        `batchDurationMs=${(performance.now() - start).toFixed(2)}`,
        `totalPendingItems=${this.total}`,
        `activeBatchKeys=${this.buffers.size}`,
        `inFlightBatches=${this.running.size}`,
      ].join(' | ');
      if (success) this.logger.debug(message);
      else this.logger.warn(message);
    }
  }

  beforeApplicationShutdown(): Promise<void> {
    if (this.shutdown) return this.shutdown;
    let finish!: () => void;
    this.shutdown = new Promise<void>((resolve) => {
      finish = resolve;
    });
    for (const batch of this.buffers.values()) this.flush(batch, 'SHUTDOWN');
    if (!this.running.size) finish();
    else {
      const deadline = setTimeout(() => {
        this.drained = undefined;
        // Stop waiting for callers only. The coordinator still owns the lock and capacity.
        for (const batch of this.running) {
          for (const caller of batch.callers)
            caller.reject(
              new BusinessException(
                ERROR_CODE.BATCHING_SHUTDOWN_TIMEOUT,
                'Write outcome unknown at shutdown',
                HttpStatus.SERVICE_UNAVAILABLE,
              ),
            );
          batch.callers.length = 0;
        }
        finish();
      }, this.options.shutdownTimeoutMs);
      this.drained = () => {
        clearTimeout(deadline);
        this.drained = undefined;
        finish();
      };
    }
    return this.shutdown;
  }
}
