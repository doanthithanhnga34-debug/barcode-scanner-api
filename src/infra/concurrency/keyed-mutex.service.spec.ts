import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ConcurrencyModule } from './concurrency.module.js';
import { createMutexKey, KeyedMutexService } from './keyed-mutex.service.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('KeyedMutexService', () => {
  let mutex: KeyedMutexService;

  beforeEach(() => {
    mutex = new KeyedMutexService();
  });

  it('exports a shared provider', async () => {
    const module = await Test.createTestingModule({
      imports: [ConcurrencyModule],
      providers: [
        {
          provide: 'consumer',
          inject: [KeyedMutexService],
          useFactory: (service: KeyedMutexService) => service,
        },
      ],
    }).compile();
    try {
      expect(module.get('consumer')).toBe(module.get(KeyedMutexService));
    } finally {
      await module.close();
    }
  });

  it('executes a single callback once', async () => {
    const callback = vi.fn(() => 42);
    await mutex.runExclusive('a', callback);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('returns the synchronous result', async () => {
    expect(await mutex.runExclusive('a', () => 42)).toBe(42);
  });

  it('preserves object identity', async () => {
    const result = { id: 1 };
    expect(await mutex.runExclusive('a', () => Promise.resolve(result))).toBe(
      result,
    );
  });

  it('infers generic return types', async () => {
    const result = mutex.runExclusive('a', () => Promise.resolve({ count: 1 }));
    expectTypeOf(result).toEqualTypeOf<Promise<{ count: number }>>();
    await result;
  });

  it('keeps the lock until the returned promise settles', async () => {
    const gate = deferred();
    const started = deferred();
    const first = mutex.runExclusive('a', () => {
      started.resolve();
      return gate.promise;
    });
    await started.promise;
    const next = vi.fn(() => 2);
    const second = mutex.runExclusive('a', next);
    await mutex.runExclusive('b', () => 0);
    expect(next).not.toHaveBeenCalled();
    gate.resolve();
    await Promise.all([first, second]);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('runs different keys concurrently', async () => {
    const gate = deferred();
    const first = mutex.runExclusive('a', () => gate.promise);
    expect(await mutex.runExclusive('b', () => 2)).toBe(2);
    expect(mutex.activeKeyCount).toBe(1);
    gate.resolve();
    await first;
  });

  it('starts callbacks in FIFO order', async () => {
    const order: number[] = [];
    const ids = [4, 2, 3, 1];
    await Promise.all(
      ids.map((id) => mutex.runExclusive('a', () => order.push(id))),
    );
    expect(order).toEqual(ids);
  });

  it('preserves synchronous exceptions', async () => {
    const error = new Error('sync');
    await expect(
      mutex.runExclusive('a', () => {
        throw error;
      }),
    ).rejects.toBe(error);
  });

  it('preserves asynchronous exceptions', async () => {
    const error = new Error('async');
    await expect(
      mutex.runExclusive('a', () => Promise.reject(error)),
    ).rejects.toBe(error);
  });

  it('releases after failure', async () => {
    await expect(
      mutex.runExclusive('a', () => Promise.reject(new Error('failed'))),
    ).rejects.toThrow('failed');
    expect(mutex.activeKeyCount).toBe(0);
    expect(await mutex.runExclusive('a', () => 1)).toBe(1);
  });

  it('runs a queued successor after a synchronous throw', async () => {
    const first = mutex.runExclusive('a', () => {
      throw new Error('sync');
    });
    const second = mutex.runExclusive('a', () => 2);
    await expect(first).rejects.toThrow('sync');
    expect(await second).toBe(2);
    expect(mutex.activeKeyCount).toBe(0);
  });

  it('continues queued work after failure', async () => {
    const error = new Error('failed');
    const results = await Promise.allSettled([
      mutex.runExclusive('a', () => Promise.reject(error)),
      mutex.runExclusive('a', () => 2),
      mutex.runExclusive('a', () => 3),
    ]);
    expect(results).toEqual([
      { status: 'rejected', reason: error },
      { status: 'fulfilled', value: 2 },
      { status: 'fulfilled', value: 3 },
    ]);
  });

  it('removes unused keys', async () => {
    const task = mutex.runExclusive('a', () => 1);
    expect(mutex.activeKeyCount).toBe(1);
    await task;
    expect(mutex.activeKeyCount).toBe(0);
  });

  it('serializes 100 callbacks without overlap', async () => {
    let active = 0;
    let peak = 0;
    let completed = 0;
    await Promise.all(
      Array.from({ length: 100 }, () =>
        mutex.runExclusive('a', async () => {
          peak = Math.max(peak, ++active);
          await Promise.resolve();
          active--;
          completed++;
        }),
      ),
    );
    expect(peak).toBe(1);
    expect(completed).toBe(100);
    expect(mutex.activeKeyCount).toBe(0);
  });

  it('tracks independent queues', async () => {
    const gates = [deferred(), deferred(), deferred()];
    const tasks = gates.map((gate, i) =>
      mutex.runExclusive(String(i), () => gate.promise),
    );
    expect(mutex.activeKeyCount).toBe(3);
    for (const [i, gate] of gates.entries()) {
      gate.resolve();
      await tasks[i];
      expect(mutex.activeKeyCount).toBe(2 - i);
    }
  });

  it('keeps the active successor visible to later arrivals', async () => {
    const gate = deferred();
    const started = deferred();
    const first = mutex.runExclusive('a', () => 1);
    const second = mutex.runExclusive('a', () => {
      started.resolve();
      return gate.promise;
    });
    await first;
    await started.promise;
    expect(mutex.activeKeyCount).toBe(1);
    const next = vi.fn(() => 3);
    const third = mutex.runExclusive('a', next);
    await mutex.runExclusive('b', () => 0);
    expect(next).not.toHaveBeenCalled();
    gate.resolve();
    await second;
    expect(await third).toBe(3);
    expect(mutex.activeKeyCount).toBe(0);
  });

  it('reuses a completed key', async () => {
    for (const id of [1, 2]) {
      expect(await mutex.runExclusive('a', () => id)).toBe(id);
      expect(mutex.activeKeyCount).toBe(0);
    }
  });

  it('distinguishes special characters and component boundaries', () => {
    expect(createMutexKey('a:b', 'c')).not.toBe(createMutexKey('a', 'b:c'));
    const sheet = 'O\'Brien "A"';
    expect(createMutexKey('a', sheet)).toBe(createMutexKey('a', sheet));
    expect(createMutexKey('a', sheet)).not.toBe(createMutexKey('b', sheet));
  });

  it('cleans up when every callback fails', async () => {
    const results = await Promise.allSettled(
      [1, 2, 3].map(() =>
        mutex.runExclusive('a', () => {
          throw new Error('failed');
        }),
      ),
    );
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(mutex.activeKeyCount).toBe(0);
  });
});
