import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { NestFactory } from '@nestjs/core';
import { ConcurrencyModule } from '../infra/concurrency/concurrency.module.js';
import {
  createMutexKey,
  KeyedMutexService,
} from '../infra/concurrency/keyed-mutex.service.js';

interface Scenario {
  scenario: string;
  totalTasks: number;
  keys: number;
  bypass?: boolean;
  failures?: number[];
}

const scenarios: Scenario[] = [
  { scenario: 'Single task', totalTasks: 1, keys: 1 },
  { scenario: 'Without mutex', totalTasks: 20, keys: 1, bypass: true },
  { scenario: 'Same key', totalTasks: 20, keys: 1 },
  { scenario: 'Different keys', totalTasks: 20, keys: 20 },
  { scenario: 'Seven keys', totalTasks: 20, keys: 7 },
  { scenario: 'Same key stress', totalTasks: 100, keys: 1 },
  {
    scenario: 'Failure recovery',
    totalTasks: 10,
    keys: 1,
    failures: [0, 3, 6],
  },
];

async function runScenario(
  mutex: KeyedMutexService,
  { scenario, totalTasks, keys, bypass = false, failures = [] }: Scenario,
) {
  const queues = Array.from({ length: keys }, (_, i) => ({
    key: createMutexKey('mock', String(i)),
    active: 0,
    expected: [] as number[],
    started: [] as number[],
    finished: [] as number[],
  }));
  const failure = new Error('Simulated failure');
  let active = 0;
  let maxConcurrentTasks = 0;
  let maxConcurrentTasksPerKey = 0;
  const start = performance.now();
  const tasks = Array.from({ length: totalTasks }, (_, id) => {
    const queue = queues[id % keys];
    assert.ok(queue);
    queue.expected.push(id);

    const task = async () => {
      queue.started.push(id);
      maxConcurrentTasks = Math.max(maxConcurrentTasks, ++active);
      maxConcurrentTasksPerKey = Math.max(
        maxConcurrentTasksPerKey,
        ++queue.active,
      );
      try {
        await delay(100);
        if (failures.includes(id)) throw failure;
        return id;
      } finally {
        active--;
        queue.active--;
        queue.finished.push(id);
      }
    };
    return bypass ? task() : mutex.runExclusive(queue.key, task);
  });

  const results = await Promise.allSettled(tasks);
  const durationMs = Math.round(performance.now() - start);
  let failedTasks = 0;
  for (const [id, result] of results.entries()) {
    if (result.status === 'rejected') {
      assert.ok(failures.includes(id));
      assert.equal(result.reason, failure);
      failedTasks++;
    } else {
      assert.equal(result.value, id);
    }
  }
  assert.equal(failedTasks, failures.length);
  assert.equal(active, 0);
  assert.equal(mutex.activeKeyCount, 0);
  assert.equal(maxConcurrentTasks, bypass ? totalTasks : keys);
  assert.equal(maxConcurrentTasksPerKey, bypass ? totalTasks : 1);
  for (const queue of queues) {
    assert.equal(queue.active, 0);
    assert.deepEqual(queue.started, queue.expected);
    if (!bypass) assert.deepEqual(queue.finished, queue.expected);
  }
  return {
    scenario,
    totalTasks,
    successfulTasks: totalTasks - failedTasks,
    failedTasks,
    durationMs,
    maxConcurrentTasks,
    maxConcurrentTasksPerKey,
    remainingKeys: mutex.activeKeyCount,
  };
}

const app = await NestFactory.createApplicationContext(ConcurrencyModule, {
  logger: false,
});
try {
  const mutex = app.get(KeyedMutexService);
  const results = [];
  for (const scenario of scenarios) {
    results.push(await runScenario(mutex, scenario));
  }
  console.table(results);
} finally {
  await app.close();
}
