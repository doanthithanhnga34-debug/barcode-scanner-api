import { Injectable, Logger } from '@nestjs/common';

import type { CacheEntry, GetOrSetOptions } from './cache.types.js';

@Injectable()
export class MemoryCacheService {
  private readonly logger = new Logger(MemoryCacheService.name);

  private readonly cache = new Map<string, CacheEntry<unknown>>();

  private readonly inFlight = new Map<string, Promise<unknown>>();

  get<T>(key: string): T | undefined {
    const entry = this.cache.get(key);

    if (!entry) {
      return undefined;
    }

    if (Date.now() >= entry.expiresAt) {
      this.cache.delete(key);

      return undefined;
    }

    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  delete(key: string): void {
    this.cache.delete(key);
    this.inFlight.delete(key);
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  async getOrSet<T>({ key, ttlMs, loader }: GetOrSetOptions<T>): Promise<T> {
    const cached = this.get<T>(key);

    if (cached !== undefined) {
      this.logger.debug(`Cache HIT | key=${key}`);

      return cached;
    }

    const pending = this.inFlight.get(key);

    if (pending) {
      this.logger.debug(`Cache JOIN | key=${key}`);

      return pending as Promise<T>;
    }

    this.logger.debug(`Cache MISS | key=${key}`);

    const promise = Promise.resolve()
      .then(loader)
      .then((value) => {
        if (this.inFlight.get(key) === promise) {
          this.set(key, value, ttlMs);
        }

        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);

    return promise;
  }
}
