import { Injectable } from '@nestjs/common';

export function createMutexKey(...parts: string[]): string {
  return JSON.stringify(parts);
}

@Injectable()
export class KeyedMutexService {
  private readonly tails = new Map<string, Promise<void>>();

  get activeKeyCount(): number {
    return this.tails.size;
  }

  /** FIFO within this instance. Awaiting a nested call on the same key deadlocks. */
  async runExclusive<T>(
    key: string,
    callback: () => T | PromiseLike<T>,
  ): Promise<T> {
    const previous = this.tails.get(key);
    // Publish before yielding. Successors wait for completion, never for the callback result.
    let release!: () => void;
    const completion = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(key, completion);

    await previous;
    try {
      return await callback();
    } finally {
      release();
      // A newer waiter owns the tail if it joined while we were running.
      if (this.tails.get(key) === completion) {
        this.tails.delete(key);
      }
    }
  }
}
