/**
 * Unit tests for WorkerPool — parallel file parsing via worker_threads.
 *
 * Tests pool creation, parallel dispatch, error handling, and graceful shutdown.
 */
import { describe, it, expect, afterEach } from '@jest/globals';

import { WorkerPool } from '@server/code-intelligence/worker-pool';

describe('WorkerPool', () => {
  let pool: WorkerPool | null = null;

  afterEach(async () => {
    if (pool && !pool.isTerminated) {
      await pool.terminate();
    }
    pool = null;
  });

  describe('pool creation', () => {
    it('should create a pool with default size (cpus - 1, min 1)', async () => {
      const os = await import('os');
      const expectedSize = Math.max(1, os.cpus().length - 1);

      pool = new WorkerPool();
      expect(pool.size).toBe(expectedSize);
      expect(pool.isInitialized).toBe(false);
      expect(pool.isTerminated).toBe(false);
    });

    it('should create a pool with custom size', () => {
      pool = new WorkerPool({ poolSize: 2 });
      expect(pool.size).toBe(2);
    });

    it('should initialize workers successfully', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();
      expect(pool.isInitialized).toBe(true);
    }, 30_000);

    it('should be idempotent on repeated init calls', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();
      await pool.init(); // Should not throw
      expect(pool.isInitialized).toBe(true);
    }, 30_000);

    it('should throw if dispatching before init', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await expect(
        pool.parseFiles([{ filePath: 'test.ts', content: 'const x = 1;' }])
      ).rejects.toThrow('not initialized');
    });
  });

  describe('parallel dispatch', () => {
    it('should parse a TypeScript file correctly', async () => {
      pool = new WorkerPool({ poolSize: 2 });
      await pool.init();

      const results = await pool.parseFiles([
        {
          filePath: '/project/test.ts',
          content: 'export function hello(): string { return "world"; }',
        },
      ]);

      expect(results).toHaveLength(1);
      expect(results[0].success).toBe(true);
      expect(results[0].languageId).toBe('typescript');
      expect(results[0].symbols).toBeDefined();
      expect(results[0].symbols!.length).toBeGreaterThan(0);
      expect(results[0].symbols!.some((s) => s.name === 'hello')).toBe(true);
    }, 30_000);

    it('should parse multiple files in parallel', async () => {
      pool = new WorkerPool({ poolSize: 2 });
      await pool.init();

      const files = [
        {
          filePath: '/project/a.ts',
          content: 'export const a = 1;',
        },
        {
          filePath: '/project/b.ts',
          content: 'export class B { method() {} }',
        },
        {
          filePath: '/project/c.py',
          content: 'def greet(name: str) -> str:\n    return f"Hello {name}"',
        },
      ];

      const results = await pool.parseFiles(files);

      expect(results).toHaveLength(3);
      expect(results[0].success).toBe(true);
      expect(results[0].symbols!.some((s) => s.name === 'a')).toBe(true);
      expect(results[1].success).toBe(true);
      expect(results[1].symbols!.some((s) => s.name === 'B')).toBe(true);
      expect(results[2].success).toBe(true);
      expect(results[2].symbols!.some((s) => s.name === 'greet')).toBe(true);
    }, 30_000);

    it('should return results in the same order as input', async () => {
      pool = new WorkerPool({ poolSize: 2 });
      await pool.init();

      const files = Array.from({ length: 5 }, (_, i) => ({
        filePath: `/project/file${i}.ts`,
        content: `export const val${i} = ${i};`,
      }));

      const results = await pool.parseFiles(files);

      expect(results).toHaveLength(5);
      for (let i = 0; i < 5; i++) {
        expect(results[i].filePath).toBe(`/project/file${i}.ts`);
        expect(results[i].success).toBe(true);
      }
    }, 30_000);

    it('should return empty array for empty input', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();

      const results = await pool.parseFiles([]);
      expect(results).toHaveLength(0);
    }, 30_000);

    it('should handle more tasks than workers', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();

      const files = Array.from({ length: 10 }, (_, i) => ({
        filePath: `/project/file${i}.ts`,
        content: `export const x${i} = ${i};`,
      }));

      const results = await pool.parseFiles(files);
      expect(results).toHaveLength(10);
      expect(results.every((r) => r.success)).toBe(true);
    }, 30_000);
  });

  describe('error handling', () => {
    it('should handle unsupported file extensions gracefully', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();

      const results = await pool.parseFiles([
        { filePath: '/project/test.xyz', content: 'some content' },
      ]);

      expect(results).toHaveLength(1);
      expect(results[0].success).toBe(false);
      expect(results[0].error).toContain('No parser');
    }, 30_000);

    it('should isolate errors per file without crashing the pool', async () => {
      pool = new WorkerPool({ poolSize: 2 });
      await pool.init();

      const results = await pool.parseFiles([
        { filePath: '/project/good.ts', content: 'export const x = 1;' },
        { filePath: '/project/bad.xyz', content: 'unsupported' },
        { filePath: '/project/also-good.ts', content: 'export function f() {}' },
      ]);

      expect(results).toHaveLength(3);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(false);
      expect(results[2].success).toBe(true);
    }, 30_000);

    it('should throw when dispatching after termination', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();
      await pool.terminate();

      await expect(
        pool.parseFiles([{ filePath: 'test.ts', content: 'const x = 1;' }])
      ).rejects.toThrow('terminated');
    }, 30_000);

    it('should throw when initializing after termination', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.terminate();

      await expect(pool.init()).rejects.toThrow('terminated');
    });
  });

  describe('graceful shutdown', () => {
    it('should terminate cleanly', async () => {
      pool = new WorkerPool({ poolSize: 2 });
      await pool.init();
      await pool.terminate();
      expect(pool.isTerminated).toBe(true);
    }, 30_000);

    it('should be idempotent on repeated terminate calls', async () => {
      pool = new WorkerPool({ poolSize: 1 });
      await pool.init();
      await pool.terminate();
      await pool.terminate(); // Should not throw
      expect(pool.isTerminated).toBe(true);
    }, 30_000);
  });
});
