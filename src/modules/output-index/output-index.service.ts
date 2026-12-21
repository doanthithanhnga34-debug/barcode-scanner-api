import { Injectable } from '@nestjs/common';

import { MemoryCacheService } from '../../infra/cache/memory-cache.service.js';

import { OUTPUT_INDEX_CACHE } from './constants/output-index.constant.js';

import type { OutputSheetIndex } from './interfaces/output-index.interface.js';

import { OutputIndexRepository } from './output-index.repository.js';

@Injectable()
export class OutputIndexService {
  constructor(
    private readonly repository: OutputIndexRepository,
    private readonly cacheService: MemoryCacheService,
  ) {}

  async getIndex(
    spreadsheetId: string,
    sheetName: string,
  ): Promise<OutputSheetIndex> {
    const key = this.getCacheKey(spreadsheetId, sheetName);

    return this.cacheService.getOrSet<OutputSheetIndex>({
      key,

      ttlMs: OUTPUT_INDEX_CACHE.TTL_MS,

      loader: () => this.repository.load(spreadsheetId, sheetName),
    });
  }

  invalidate(spreadsheetId: string, sheetName: string): void {
    const key = this.getCacheKey(spreadsheetId, sheetName);

    this.cacheService.delete(key);
  }

  private getCacheKey(spreadsheetId: string, sheetName: string): string {
    return [OUTPUT_INDEX_CACHE.PREFIX, spreadsheetId, sheetName].join(':');
  }
}
