import { Module } from '@nestjs/common';

import { MemoryCacheService } from './memory-cache.service.js';

@Module({
  providers: [MemoryCacheService],
  exports: [MemoryCacheService],
})
export class CacheModule {}
