import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  createMutexKey,
  KeyedMutexService,
} from '../../infra/concurrency/keyed-mutex.service.js';
import { ExpirationsRepository } from './expirations.repository.js';
import type {
  ExpirationBatchWriteOptions,
  ExpirationBatchWriteResult,
} from './interfaces/expiration-write.interface.js';

@Injectable()
export class ExpirationsWriteCoordinator {
  private readonly logger = new Logger(ExpirationsWriteCoordinator.name);

  constructor(
    @Inject(KeyedMutexService) private readonly mutex: KeyedMutexService,
    @Inject(ExpirationsRepository)
    private readonly repository: Pick<ExpirationsRepository, 'batchUpdate'>,
  ) {}

  batchUpdate(
    input: ExpirationBatchWriteOptions,
  ): Promise<ExpirationBatchWriteResult> {
    const submitted = performance.now();
    const key = createMutexKey(input.spreadsheetId, input.sheetName);

    // Keep row resolution, verification and the write under the same lock.
    return this.mutex.runExclusive(key, async () => {
      const started = performance.now();
      let success = false;
      try {
        const result = await this.repository.batchUpdate(input);
        success = true;
        return result;
      } finally {
        const finished = performance.now();
        const message = [
          'Expiration write',
          `sheet=${JSON.stringify(input.sheetName)}`,
          `batchSize=${input.items.length}`,
          `dryRun=${input.dryRun ?? true}`,
          `success=${success}`,
          `queueWaitMs=${(started - submitted).toFixed(2)}`,
          `executionMs=${(finished - started).toFixed(2)}`,
          `totalMs=${(finished - submitted).toFixed(2)}`,
        ].join(' | ');
        if (success) this.logger.debug(message);
        else this.logger.warn(message);
      }
    });
  }
}
