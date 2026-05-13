/**
 * Regression test: CI Worker Thread does not block the main event loop.
 *
 * Before this fix, CodeIntelligenceService ran fs.readFileSync and sync SQLite
 * operations on the main thread, causing multi-second freezes during project
 * indexing. Now CI runs in a Worker Thread behind CIProxy.
 *
 * This test verifies:
 *   1. CIProxy.init() does not block the main event loop (setImmediate fires < 100ms)
 *   2. Proxy methods return promises and resolve via RPC without blocking
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { CIProxy } from '@server/code-intelligence/ci-proxy';

import type { Worker } from 'worker_threads';

describe('CI Worker Thread — Non-blocking regression', () => {
  let proxy: CIProxy | null = null;
  const tmpDir = path.join(os.tmpdir(), `ci-test-${Date.now()}`);

  afterAll(async () => {
    if (proxy) {
      // Directly terminate the worker to avoid the 30s RPC timeout in shutdown().
      // In tests where init fails (no tree-sitter WASM), the graceful shutdown RPC
      // would hang until the timeout fires, leaving open handles.
      const worker = (proxy as unknown as { worker: Worker | null }).worker;
      if (worker) {
        await worker.terminate();
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }, 10_000);

  it('event loop remains responsive during CIProxy init', async () => {
    fs.mkdirSync(tmpDir, { recursive: true });
    const dbPath = path.join(tmpDir, 'code-intelligence.db');

    proxy = new CIProxy(dbPath);

    // Fire-and-forget: start init (which spawns the worker and loads CI inside it)
    const initPromise = proxy.init();

    // Immediately measure event loop responsiveness.
    // If the worker thread is truly off-main-thread, setImmediate should fire
    // almost instantly — well under 100ms.
    const start = performance.now();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(100);

    // Wait for init to finish (may succeed or fail depending on tree-sitter WASM
    // availability in the test env — either outcome is fine for this test).
    try {
      await initPromise;
    } catch {
      // Init failure is acceptable; we already proved the event loop wasn't blocked.
    }
  });

  it('proxy methods return promises and resolve via RPC (not blocking)', async () => {
    // Skip if init failed (proxy not ready)
    if (!proxy || !proxy.isReady()) {
      console.log('Skipping: CIProxy init did not succeed (tree-sitter WASM likely unavailable)');
      return;
    }

    const qe = proxy.getQueryEngine();

    // Query a non-existent project — should return an empty/error result via RPC
    // without blocking the main thread.
    const start = performance.now();
    const resultPromise = qe.getOutline('/nonexistent', 'foo.ts');

    // Event loop must remain responsive while the RPC is in flight
    await new Promise<void>((resolve) => setImmediate(resolve));
    const loopDelay = performance.now() - start;
    expect(loopDelay).toBeLessThan(100);

    // Await the actual result (may throw or return empty)
    try {
      const result = await resultPromise;
      expect(result).toBeDefined();
    } catch {
      // RPC error for non-existent project is acceptable
    }
  });
});
