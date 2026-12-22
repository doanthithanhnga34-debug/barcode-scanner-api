import { Module } from '@nestjs/common';
import { KeyedMutexService } from './keyed-mutex.service.js';

@Module({
  providers: [KeyedMutexService],
  exports: [KeyedMutexService],
})
export class ConcurrencyModule {}
