/**
 * Memory Monitor Middleware
 *
 * Periodically samples process.memoryUsage() in development mode.
 * Retains the last 1 hour of data points, accessible via debug API.
 */

import { createLogger } from '@server/utils/logger';

export interface MemorySample {
  timestamp: number;
  rss: number;
  heapTotal: number;
  heapUsed: number;
  external: number;
  arrayBuffers: number;
}

const MAX_SAMPLES = 120; // 1 hour at 30s intervals

const log = createLogger(import.meta.url);
const SAMPLE_INTERVAL_MS = 30_000;

let samples: MemorySample[] = [];
let intervalId: ReturnType<typeof setInterval> | null = null;

function takeSample(): MemorySample {
  const mem = process.memoryUsage();
  return {
    timestamp: Date.now(),
    rss: mem.rss,
    heapTotal: mem.heapTotal,
    heapUsed: mem.heapUsed,
    external: mem.external,
    arrayBuffers: mem.arrayBuffers,
  };
}

/**
 * Start the memory sampling loop.
 * Call once during server startup in development mode.
 */
export function startMemoryMonitor(): void {
  if (intervalId) return;

  // Take an initial sample immediately
  samples.push(takeSample());

  intervalId = setInterval(() => {
    samples.push(takeSample());
    if (samples.length > MAX_SAMPLES) {
      samples = samples.slice(-MAX_SAMPLES);
    }
  }, SAMPLE_INTERVAL_MS);

  // Don't prevent process exit
  intervalId.unref();

  log.debug('Memory monitor started (30s interval, 1h retention)');
}

/**
 * Stop the memory sampling loop.
 */
export function stopMemoryMonitor(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

/**
 * Get all collected memory samples.
 */
export function getMemorySamples(): MemorySample[] {
  return samples;
}

/**
 * Get the latest memory sample (takes a fresh one).
 */
export function getCurrentMemory(): MemorySample {
  return takeSample();
}
