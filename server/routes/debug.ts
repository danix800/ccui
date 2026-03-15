/**
 * Debug API Routes
 *
 * Memory diagnostics and debugging endpoints.
 * Only available in development mode (when dist/index.html does not exist).
 */

import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import v8 from 'v8';

import express from 'express';

import { getServerDir } from '@server/index/config';
import { getConnectedClients, getPtySessionsMap, getWss } from '@server/index/shared-state';
import {
  getCurrentMemory,
  getMemorySamples,
  startMemoryMonitor,
} from '@server/middleware/memory-monitor';
import logger from '@server/utils/logger';

import type { Request, Response } from 'express';

// Declare global.gc that may be exposed via --expose-gc
declare const gc: (() => void) | undefined;

const router = express.Router();

// ──────────────────────────────────────────────────────────────────────────────
// Guard: only enable in development mode
// ──────────────────────────────────────────────────────────────────────────────

function isDevelopment(): boolean {
  // When started via dev-manager, this env var is always set
  if (process.env.CLAUDE_CODE_UI_DEV === 'true') return true;
  const distIndexPath = path.join(getServerDir(), '../dist/index.html');
  return !fs.existsSync(distIndexPath);
}

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory — current memory snapshot
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory', (_req: Request, res: Response): void => {
  if (!isDevelopment()) {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }

  const memUsage = process.memoryUsage();
  const heapStats = v8.getHeapStatistics();

  res.json({
    timestamp: Date.now(),
    processMemory: {
      rss: memUsage.rss,
      heapTotal: memUsage.heapTotal,
      heapUsed: memUsage.heapUsed,
      external: memUsage.external,
      arrayBuffers: memUsage.arrayBuffers,
    },
    v8Heap: {
      totalHeapSize: heapStats.total_heap_size,
      totalHeapSizeExecutable: heapStats.total_heap_size_executable,
      totalPhysicalSize: heapStats.total_physical_size,
      totalAvailableSize: heapStats.total_available_size,
      usedHeapSize: heapStats.used_heap_size,
      heapSizeLimit: heapStats.heap_size_limit,
      mallocedMemory: heapStats.malloced_memory,
      peakMallocedMemory: heapStats.peak_malloced_memory,
      numberOfNativeContexts: heapStats.number_of_native_contexts,
      numberOfDetachedContexts: heapStats.number_of_detached_contexts,
    },
    uptime: process.uptime(),
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory/samples — time-series from background monitor
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory/samples', (_req: Request, res: Response): void => {
  if (!isDevelopment()) {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }

  res.json({
    samples: getMemorySamples(),
    current: getCurrentMemory(),
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory/sample — on-demand sampling over a duration
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory/sample', (req: Request, res: Response): void => {
  if (!isDevelopment()) {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }

  const duration = Math.min(Number(req.query.duration) || 60, 300); // max 5 min
  const interval = Math.max(Number(req.query.interval) || 5, 1); // min 1s
  const totalSamples = Math.floor(duration / interval);

  const collected: { timestamp: number; rss: number; heapUsed: number; heapTotal: number }[] = [];

  let count = 0;
  const timer = setInterval(() => {
    const mem = process.memoryUsage();
    collected.push({
      timestamp: Date.now(),
      rss: mem.rss,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
    });
    count++;
    if (count >= totalSamples) {
      clearInterval(timer);
      res.json({
        duration,
        interval,
        samplesCollected: collected.length,
        samples: collected,
      });
    }
  }, interval * 1000);

  // Safety: ensure response is sent even if something goes wrong
  req.on('close', () => {
    clearInterval(timer);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debug/memory/gc — trigger manual garbage collection
// ──────────────────────────────────────────────────────────────────────────────

router.post('/memory/gc', (_req: Request, res: Response): void => {
  if (!isDevelopment()) {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }

  if (typeof gc !== 'function') {
    res.status(400).json({
      error: 'GC not exposed. Start the server with --expose-gc flag.',
      hint: 'Add NODE_OPTIONS="--expose-gc" to your environment or modify the start script.',
    });
    return;
  }

  const before = process.memoryUsage();
  gc();
  const after = process.memoryUsage();

  res.json({
    before: {
      rss: before.rss,
      heapUsed: before.heapUsed,
      heapTotal: before.heapTotal,
    },
    after: {
      rss: after.rss,
      heapUsed: after.heapUsed,
      heapTotal: after.heapTotal,
    },
    freed: {
      rss: before.rss - after.rss,
      heapUsed: before.heapUsed - after.heapUsed,
      heapTotal: before.heapTotal - after.heapTotal,
    },
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debug/memory/heap-snapshot — write V8 heap snapshot to file
// ──────────────────────────────────────────────────────────────────────────────

router.post('/memory/heap-snapshot', (_req: Request, res: Response): void => {
  if (!isDevelopment()) {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }

  try {
    const snapshotDir = path.join(getServerDir(), '../.debug');
    if (!fs.existsSync(snapshotDir)) {
      fs.mkdirSync(snapshotDir, { recursive: true });
    }

    const filename = `heap-${Date.now()}.heapsnapshot`;
    const filepath = path.join(snapshotDir, filename);

    v8.writeHeapSnapshot(filepath);

    logger.info(`Heap snapshot written to ${filepath}`);

    res.json({
      path: filepath,
      filename,
      size: fs.statSync(filepath).size,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: 'Failed to write heap snapshot', details: message });
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory/event-listeners — EventEmitter listener stats
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory/event-listeners', (_req: Request, res: Response): void => {
  if (!isDevelopment()) {
    res.status(404).json({ error: 'Not available in production' });
    return;
  }

  const stats: Record<string, unknown> = {};

  // Process-level listeners
  const processEvents = process.eventNames();
  stats.process = {
    totalListeners: processEvents.reduce((sum, evt) => sum + process.listenerCount(evt), 0),
    events: Object.fromEntries(processEvents.map((evt) => [evt, process.listenerCount(evt)])),
    maxListeners: process.getMaxListeners(),
  };

  // WebSocket server listeners
  const wss = getWss();
  if (wss) {
    const wssEvents = wss.eventNames();
    stats.websocketServer = {
      totalListeners: wssEvents.reduce((sum, evt) => sum + wss.listenerCount(evt), 0),
      events: Object.fromEntries(wssEvents.map((evt) => [evt, wss.listenerCount(evt)])),
      connectedClients: getConnectedClients().size,
    };
  }

  // PTY session count
  const ptySessions = getPtySessionsMap();
  stats.ptySessions = {
    activeCount: ptySessions.size,
    sessions: Array.from(ptySessions.entries()).map(([key, info]) => ({
      key,
      status: info.status ?? 'unknown',
      hasWebSocket: !!info.ws,
    })),
  };

  // Global EventEmitter default max listeners
  stats.defaultMaxListeners = EventEmitter.defaultMaxListeners;

  res.json(stats);
});

// ──────────────────────────────────────────────────────────────────────────────
// Initialization: start background monitor when routes are mounted in dev mode
// ──────────────────────────────────────────────────────────────────────────────

if (!fs.existsSync(path.join(getServerDir(), '../dist/index.html'))) {
  startMemoryMonitor();
}

export default router;
