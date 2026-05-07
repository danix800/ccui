/**
 * Code Intelligence — Watcher Unit Tests
 *
 * Tests for: directory watch with ignored callback, error degradation,
 * file count limits, error log rate limiting.
 * Uses mocked chokidar — no filesystem required.
 *
 * Pattern: jest.unstable_mockModule (ESM) + dynamic import
 */

import { EventEmitter } from 'events';

import { jest } from '@jest/globals';

import type { Indexer } from '@server/code-intelligence/indexer';

// ── Mock chokidar ──────────────────────────────────────────────────────────

class MockFSWatcher extends EventEmitter {
  closed = false;
  async close(): Promise<void> {
    this.closed = true;
    this.removeAllListeners();
  }
}

let mockWatcher: MockFSWatcher;

const watchFn = jest.fn(() => {
  mockWatcher = new MockFSWatcher();
  return mockWatcher;
});

jest.unstable_mockModule('chokidar', () => ({
  default: { watch: watchFn },
}));

// ── Mock readdirp (for fallback scan) ─────────────────────────────────────

jest.unstable_mockModule('readdirp', () => ({
  readdirp: jest.fn(() => {
    // Return an async iterable that yields no entries
    return {
      [Symbol.asyncIterator]() {
        return { next: async () => ({ done: true, value: undefined }) };
      },
    };
  }),
}));

// ── Mock logger ───────────────────────────────────────────────────────────

const mockLogInstance = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => mockLogInstance),
}));

// Dynamic import after mocks
const { CodeIntelligenceWatcher, IGNORED_DIRS, ERROR_THRESHOLD, DEFAULT_MAX_WATCH_FILES } =
  await import('@server/code-intelligence/watcher');

// ── Mock indexer ───────────────────────────────────────────────────────────

function createMockIndexer(): Indexer {
  return {
    indexFiles: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    deleteFile: jest.fn(),
    invalidateSkeleton: jest.fn(),
  } as unknown as Indexer;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('CodeIntelligenceWatcher', () => {
  let indexer: Indexer;
  const projectPath = '/test/project';
  const extensions = ['.ts', '.tsx', '.js'];

  beforeEach(() => {
    indexer = createMockIndexer();
    watchFn.mockClear();
    mockLogInstance.debug.mockClear();
    mockLogInstance.info.mockClear();
    mockLogInstance.warn.mockClear();
    mockLogInstance.error.mockClear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ── P0-1: Directory watch with ignored callback ──────────────────────

  describe('P0-1: Directory watch with ignored callback', () => {
    it('watches project directory with ignored callback function', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      expect(watchFn).toHaveBeenCalledWith(
        projectPath,
        expect.objectContaining({
          ignored: expect.any(Function),
          persistent: true,
        })
      );

      await watcher.stop();
    });

    it('ignored callback rejects unsupported file extensions', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const opts = (watchFn.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
      const ignored = opts.ignored as (
        p: string,
        s?: { isFile(): boolean; isDirectory(): boolean }
      ) => boolean;

      // Supported extensions should pass through
      expect(
        ignored('/test/project/src/app.ts', { isFile: () => true, isDirectory: () => false })
      ).toBe(false);
      expect(
        ignored('/test/project/src/index.tsx', { isFile: () => true, isDirectory: () => false })
      ).toBe(false);
      expect(
        ignored('/test/project/src/util.js', { isFile: () => true, isDirectory: () => false })
      ).toBe(false);

      // Unsupported extensions should be ignored
      expect(
        ignored('/test/project/README.md', { isFile: () => true, isDirectory: () => false })
      ).toBe(true);
      expect(
        ignored('/test/project/image.png', { isFile: () => true, isDirectory: () => false })
      ).toBe(true);

      await watcher.stop();
    });

    it('ignored callback prunes IGNORED_DIRS directories', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const opts = (watchFn.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
      const ignored = opts.ignored as (
        p: string,
        s?: { isFile(): boolean; isDirectory(): boolean }
      ) => boolean;

      // Ignored directories should be pruned
      expect(
        ignored('/test/project/node_modules', { isFile: () => false, isDirectory: () => true })
      ).toBe(true);
      expect(ignored('/test/project/.git', { isFile: () => false, isDirectory: () => true })).toBe(
        true
      );
      expect(ignored('/test/project/venv', { isFile: () => false, isDirectory: () => true })).toBe(
        true
      );

      // Non-ignored directories should pass through
      expect(ignored('/test/project/src', { isFile: () => false, isDirectory: () => true })).toBe(
        false
      );
      expect(ignored('/test/project/lib', { isFile: () => false, isDirectory: () => true })).toBe(
        false
      );

      await watcher.stop();
    });

    it('ignored callback filters IGNORED_DIRS even without stats (no-stats path)', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const opts = (watchFn.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
      const ignored = opts.ignored as (
        p: string,
        s?: { isFile(): boolean; isDirectory(): boolean }
      ) => boolean;

      // Without stats (chokidar initial path check), ignored dirs should still be filtered
      expect(ignored('/test/project/node_modules')).toBe(true);
      expect(ignored('/test/project/target')).toBe(true);
      expect(ignored('/test/project/.git')).toBe(true);
      expect(ignored('/test/project/.venv')).toBe(true);

      // Non-ignored paths without stats should pass through
      expect(ignored('/test/project/src')).toBe(false);
      expect(ignored('/test/project/lib')).toBe(false);
      expect(ignored('/test/project/app.ts')).toBe(false);

      await watcher.stop();
    });

    it('ignored callback skips minified and lock files', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const opts = (watchFn.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
      const ignored = opts.ignored as (
        p: string,
        s?: { isFile(): boolean; isDirectory(): boolean }
      ) => boolean;
      const fileStats = { isFile: () => true, isDirectory: () => false };

      expect(ignored('/test/project/bundle.min.js', fileStats)).toBe(true);
      expect(ignored('/test/project/package-lock.json', fileStats)).toBe(true);
      expect(ignored('/test/project/.env', fileStats)).toBe(true);
      expect(ignored('/test/project/.env.local', fileStats)).toBe(true);

      await watcher.stop();
    });

    it('status transitions from idle → running → idle', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      expect(watcher.status).toBe('idle');

      await watcher.start();
      expect(watcher.status).toBe('running');

      await watcher.stop();
      expect(watcher.status).toBe('idle');
    });
  });

  // ── P0-2: Error degradation ──────────────────────────────────────────

  describe('P0-2: Error degradation', () => {
    it('falls back to no-watch scan after EMFILE errors during initial scan', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      expect(watcher.status).toBe('running');

      // Fire EMFILE errors up to threshold
      for (let i = 0; i < ERROR_THRESHOLD; i++) {
        const err = Object.assign(new Error('EMFILE: too many open files'), { code: 'EMFILE' });
        mockWatcher.emit('error', err);
      }

      // Should NOT be degraded — falls back to readdirp scan
      expect(watcher.status).toBe('running');
      expect(watcher.statusReason).toBeNull();
      expect(mockWatcher.closed).toBe(true);
    });

    it('does not degrade below threshold', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      for (let i = 0; i < ERROR_THRESHOLD - 1; i++) {
        const err = Object.assign(new Error('test error'), { code: 'ENOENT' });
        mockWatcher.emit('error', err);
      }

      expect(watcher.status).toBe('running');
      await watcher.stop();
    });

    it('falls back to scan for non-EMFILE errors during initial scan too', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      for (let i = 0; i < ERROR_THRESHOLD; i++) {
        const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        mockWatcher.emit('error', err);
      }

      // During initial scan, ALL errors fall back to readdirp scan
      expect(watcher.status).toBe('running');
      expect(watcher.statusReason).toBeNull();
      expect(mockWatcher.closed).toBe(true);
    });

    it('degrades normally for errors after initial scan is complete', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Complete initial scan
      mockWatcher.emit('ready');

      for (let i = 0; i < ERROR_THRESHOLD; i++) {
        const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        mockWatcher.emit('error', err);
      }

      expect(watcher.status).toBe('degraded');
      expect(watcher.statusReason).toContain('EACCES');
      expect(mockWatcher.closed).toBe(true);
    });

    it('statusReason is null when running normally', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      expect(watcher.statusReason).toBeNull();
      await watcher.stop();
    });
  });

  // ── P0-3: Ignored directories ────────────────────────────────────────

  describe('P0-3: IGNORED_DIRS', () => {
    it('includes common non-source directories', () => {
      expect(IGNORED_DIRS.has('node_modules')).toBe(true);
      expect(IGNORED_DIRS.has('.git')).toBe(true);
      expect(IGNORED_DIRS.has('.history')).toBe(true);
      expect(IGNORED_DIRS.has('.tmp')).toBe(true);
      expect(IGNORED_DIRS.has('.svelte-kit')).toBe(true);
      expect(IGNORED_DIRS.has('.cargo')).toBe(true);
      expect(IGNORED_DIRS.has('target')).toBe(true);
      expect(IGNORED_DIRS.has('.venv')).toBe(true);
      expect(IGNORED_DIRS.has('venv')).toBe(true);
      expect(IGNORED_DIRS.has('.tox')).toBe(true);
      expect(IGNORED_DIRS.has('.cache')).toBe(true);
      expect(IGNORED_DIRS.has('vendor')).toBe(true);
    });
  });

  // ── P2-1: File count limit ──────────────────────────────────────────

  describe('P2-1: File count limit', () => {
    it('uses default maxWatchFiles when not configured', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Simulate initial scan with files under the limit
      for (let i = 0; i < 100; i++) {
        mockWatcher.emit('add', `/test/project/src/file${i}.ts`);
      }

      expect(watcher.status).toBe('running');
      await watcher.stop();
    });

    it('falls back to scan when file count exceeds configured limit during initial scan', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions, {
        maxWatchFiles: 5,
      });
      await watcher.start();

      expect(watcher.status).toBe('running');

      // Simulate initial scan — files 1-5 are fine, file 6 triggers fallback
      for (let i = 0; i < 6; i++) {
        mockWatcher.emit('add', `/test/project/src/file${i}.ts`);
      }

      // Should fall back to readdirp scan, NOT degrade
      expect(watcher.status).toBe('running');
      expect(watcher.statusReason).toBeNull();
      expect(mockWatcher.closed).toBe(true);
    });

    it('does not degrade if maxWatchFiles is 0 (unlimited)', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions, {
        maxWatchFiles: 0,
      });
      await watcher.start();

      // Simulate lots of files
      for (let i = 0; i < 200; i++) {
        mockWatcher.emit('add', `/test/project/src/file${i}.ts`);
      }

      expect(watcher.status).toBe('running');
      await watcher.stop();
    });

    it('does not enforce limit after initial scan completes', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions, {
        maxWatchFiles: 5,
      });
      await watcher.start();

      // Add 3 files during initial scan
      for (let i = 0; i < 3; i++) {
        mockWatcher.emit('add', `/test/project/src/file${i}.ts`);
      }

      // Complete initial scan
      mockWatcher.emit('ready');

      // Add more files after ready — should not trigger degrade
      for (let i = 3; i < 20; i++) {
        mockWatcher.emit('add', `/test/project/src/file${i}.ts`);
      }

      expect(watcher.status).toBe('running');
      await watcher.stop();
    });

    it('defaults to DEFAULT_MAX_WATCH_FILES constant', () => {
      expect(DEFAULT_MAX_WATCH_FILES).toBe(10_000);
    });
  });

  // ── P2-2: Error log rate limit ──────────────────────────────────────

  describe('P2-2: Error log rate limiting', () => {
    it('fires rapid EMFILE errors without crashing and falls back to scan', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Fire 100 EMFILE errors in rapid succession (simulating the real-world scenario)
      for (let i = 0; i < 100; i++) {
        const err = Object.assign(new Error('EMFILE: too many open files'), { code: 'EMFILE' });
        mockWatcher.emit('error', err);

        // After fallback scan triggers, watcher is closed — further errors are no-ops
        if (mockWatcher.closed) break;
      }

      // Should fall back to scan, not degrade
      expect(watcher.status).toBe('running');
      expect(mockWatcher.closed).toBe(true);
    });

    it('handles multiple distinct error codes — degrades after initial scan complete', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Complete initial scan so errors trigger normal degradation
      mockWatcher.emit('ready');

      // Fire errors of different codes, each below threshold
      for (let i = 0; i < ERROR_THRESHOLD - 1; i++) {
        const err = Object.assign(new Error(`ENOENT ${i}`), { code: 'ENOENT' });
        mockWatcher.emit('error', err);
      }
      // 4 ENOENT errors → still running (threshold is 5 for total)
      // Add one more different code error
      const err2 = Object.assign(new Error('EACCES'), { code: 'EACCES' });
      mockWatcher.emit('error', err2);

      // Total errors = ERROR_THRESHOLD → degrades (after initial scan)
      expect(watcher.status).toBe('degraded');
    });

    it('logs first error, suppresses subsequent within interval', async () => {
      // Use a high error threshold so we can test rate limiting without degrading
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Clear log calls from start()
      mockLogInstance.error.mockClear();

      // First error — should be logged
      const err1 = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
      mockWatcher.emit('error', err1);
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Second error (same code, within interval) — should be suppressed
      const err2 = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
      mockWatcher.emit('error', err2);
      // Still only 1 log.error call for this error code
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Third error — still suppressed
      const err3 = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
      mockWatcher.emit('error', err3);
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);
    });

    it('emits summary with suppressed count after interval elapses', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      mockLogInstance.error.mockClear();

      // First error — logged
      mockWatcher.emit('error', Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Suppress 3 more errors within interval
      for (let i = 0; i < 3; i++) {
        mockWatcher.emit('error', Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      }
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1); // still suppressed

      // Advance past the 60s rate limit interval
      jest.advanceTimersByTime(61_000);

      // Next error should trigger a summary log
      mockWatcher.emit('error', Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

      // Should now have 2 log.error calls (initial + summary)
      // Plus 1 log.warn for exceeding error threshold (5 total errors now)
      expect(mockLogInstance.error).toHaveBeenCalledTimes(2);

      // The second log should contain the suppressed count
      const secondCall = mockLogInstance.error.mock.calls[1];
      expect(secondCall[0]).toContain('occurred');
      expect(secondCall[0]).toContain('more time');
    });
  });

  // ── File enqueue/dequeue ────────────────────────────────────────────

  describe('File enqueueing', () => {
    it('enqueues supported files and ignores unsupported', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Complete initial scan first
      mockWatcher.emit('ready');

      // These should be enqueued
      mockWatcher.emit('add', '/test/project/src/app.ts');
      mockWatcher.emit('change', '/test/project/src/utils.tsx');

      // These should be ignored (unsupported extension)
      mockWatcher.emit('add', '/test/project/README.md');
      mockWatcher.emit('add', '/test/project/image.png');

      // Fast-forward past debounce
      jest.advanceTimersByTime(600);

      // Wait for the async flush
      await Promise.resolve();

      expect(indexer.indexFiles).toHaveBeenCalled();

      await watcher.stop();
    });

    it('handles unlink events for deletion', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      mockWatcher.emit('ready');

      mockWatcher.emit('unlink', '/test/project/src/old.ts');

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.deleteFile).toHaveBeenCalledWith(projectPath, '/test/project/src/old.ts');
      await watcher.stop();
    });
  });
});
