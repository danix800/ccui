/**
 * Performance regression tests for project discovery cold start.
 *
 * Tests the pLimit concurrency limiter used in getProjects() to verify
 * that parallel I/O processing stays within acceptable time bounds.
 */

import { describe, it, expect } from '@jest/globals';

// ── pLimit implementation (mirrors discovery.ts) ────────────────────────────

function pLimit(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return <T>(fn: () => Promise<T>): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        active++;
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            if (queue.length > 0) queue.shift()!();
          });
      };
      if (active < concurrency) run();
      else queue.push(run);
    });
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('Project discovery performance', () => {
  it('pLimit(8) processes 40 tasks with ~5ms each in < 200ms (not 40*5=200ms sequential)', async () => {
    const limit = pLimit(8);
    const taskCount = 40;
    const perTaskMs = 5;

    const start = performance.now();
    const results = await Promise.all(
      Array.from({ length: taskCount }, (_, i) =>
        limit(
          () =>
            new Promise<number>((resolve) => {
              setTimeout(() => resolve(i), perTaskMs);
            })
        )
      )
    );
    const elapsed = performance.now() - start;

    expect(results).toHaveLength(taskCount);
    expect(results[0]).toBe(0);
    expect(results[taskCount - 1]).toBe(taskCount - 1);

    // With concurrency=8 and 40 tasks at 5ms each:
    // Sequential would be 200ms, parallel(8) should be ~25ms (5 batches * 5ms)
    // Allow generous headroom for CI
    expect(elapsed).toBeLessThan(200);
  });

  it('pLimit(1) processes tasks sequentially', async () => {
    const limit = pLimit(1);
    const order: number[] = [];

    await Promise.all(
      [0, 1, 2].map((i) =>
        limit(async () => {
          order.push(i);
        })
      )
    );

    expect(order).toEqual([0, 1, 2]);
  });

  it('pLimit respects concurrency bound', async () => {
    const limit = pLimit(2);
    let maxConcurrent = 0;
    let current = 0;

    await Promise.all(
      Array.from({ length: 10 }, () =>
        limit(async () => {
          current++;
          maxConcurrent = Math.max(maxConcurrent, current);
          await new Promise((r) => setTimeout(r, 10));
          current--;
        })
      )
    );

    expect(maxConcurrent).toBeLessThanOrEqual(2);
  });
});
