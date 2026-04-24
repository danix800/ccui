/**
 * Unit tests for server/middleware/memory-monitor.ts
 *
 * The module uses setInterval and process.memoryUsage.
 * We mock @server/utils/logger and control time via jest fake timers.
 */
import { jest } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { startMemoryMonitor, stopMemoryMonitor, getMemorySamples, getCurrentMemory } =
  await import('@server/middleware/memory-monitor');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Ensure the monitor is stopped between tests */
function resetMonitor(): void {
  stopMemoryMonitor();
}

beforeEach(() => {
  jest.useFakeTimers();
  resetMonitor();
});

afterEach(() => {
  stopMemoryMonitor();
  jest.useRealTimers();
});

// ===========================================================================
// getCurrentMemory
// ===========================================================================

describe('getCurrentMemory', () => {
  it('returns an object with all required memory fields', () => {
    const sample = getCurrentMemory();
    expect(sample).toHaveProperty('timestamp');
    expect(sample).toHaveProperty('rss');
    expect(sample).toHaveProperty('heapTotal');
    expect(sample).toHaveProperty('heapUsed');
    expect(sample).toHaveProperty('external');
    expect(sample).toHaveProperty('arrayBuffers');
  });

  it('timestamp is within 5s of Date.now()', () => {
    const before = Date.now();
    const sample = getCurrentMemory();
    const after = Date.now();
    expect(sample.timestamp).toBeGreaterThanOrEqual(before);
    expect(sample.timestamp).toBeLessThanOrEqual(after);
  });

  it('all numeric fields are non-negative', () => {
    const sample = getCurrentMemory();
    expect(sample.rss).toBeGreaterThanOrEqual(0);
    expect(sample.heapTotal).toBeGreaterThanOrEqual(0);
    expect(sample.heapUsed).toBeGreaterThanOrEqual(0);
    expect(sample.external).toBeGreaterThanOrEqual(0);
    expect(sample.arrayBuffers).toBeGreaterThanOrEqual(0);
  });
});

// ===========================================================================
// startMemoryMonitor / stopMemoryMonitor
// ===========================================================================

describe('startMemoryMonitor + stopMemoryMonitor', () => {
  it('takes an initial sample immediately on start', () => {
    startMemoryMonitor();
    const samples = getMemorySamples();
    expect(samples.length).toBeGreaterThanOrEqual(1);
  });

  it('adds samples on each 30s interval tick', () => {
    startMemoryMonitor();
    const initial = getMemorySamples().length;

    jest.advanceTimersByTime(30_000);
    expect(getMemorySamples().length).toBe(initial + 1);

    jest.advanceTimersByTime(30_000);
    expect(getMemorySamples().length).toBe(initial + 2);
  });

  it('stopMemoryMonitor prevents further sample collection', () => {
    startMemoryMonitor();
    const countAfterStart = getMemorySamples().length;

    stopMemoryMonitor();
    jest.advanceTimersByTime(90_000); // 3 intervals

    expect(getMemorySamples().length).toBe(countAfterStart);
  });

  it('calling startMemoryMonitor twice does not register a second interval', () => {
    startMemoryMonitor();
    const countAfterFirstStart = getMemorySamples().length;

    startMemoryMonitor(); // second call — should be a no-op

    jest.advanceTimersByTime(30_000);
    // Only ONE interval should have fired, not two
    expect(getMemorySamples().length).toBe(countAfterFirstStart + 1);
  });

  it('calling stopMemoryMonitor when not started is safe (no throw)', () => {
    expect(() => stopMemoryMonitor()).not.toThrow();
  });
});

// ===========================================================================
// getMemorySamples
// ===========================================================================

describe('getMemorySamples', () => {
  it('returns an array', () => {
    expect(Array.isArray(getMemorySamples())).toBe(true);
  });

  it('each sample has the expected shape', () => {
    startMemoryMonitor();
    jest.advanceTimersByTime(30_000);
    const samples = getMemorySamples();
    for (const s of samples) {
      expect(s).toMatchObject({
        timestamp: expect.any(Number),
        rss: expect.any(Number),
        heapTotal: expect.any(Number),
        heapUsed: expect.any(Number),
        external: expect.any(Number),
        arrayBuffers: expect.any(Number),
      });
    }
  });
});
