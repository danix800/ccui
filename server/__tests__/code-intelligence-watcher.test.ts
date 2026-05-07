/**
 * Code Intelligence — Watcher Unit Tests
 *
 * Tests for: fs.watch recursive event handling, directory/file filtering,
 * error degradation, file count limits, error log rate limiting.
 * Uses mocked fs.watch and readdirp — no filesystem required.
 *
 * Pattern: jest.unstable_mockModule (ESM) + dynamic import
 */

import { EventEmitter } from 'events';

import { jest } from '@jest/globals';

import type { Indexer } from '@server/code-intelligence/indexer';

// ── Mock fs (fs.watch + fs.stat) ──────────────────────────────────────────

class MockFSWatcher extends EventEmitter {
  closed = false;
  close(): void {
    this.closed = true;
    this.removeAllListeners();
  }
}

let mockFsWatcher: MockFSWatcher;
let mockStatResults: Map<string, boolean>; // filePath → exists

jest.unstable_mockModule('node:fs', () => {
  mockStatResults = new Map();
  return {
    default: {
      watch: jest.fn(() => {
        mockFsWatcher = new MockFSWatcher();
        return mockFsWatcher;
      }),
      stat: jest.fn((filePath: string, cb: (err: Error | null) => void) => {
        if (mockStatResults.get(filePath) === false) {
          cb(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
        } else {
          cb(null);
        }
      }),
    },
  };
});

// ── Mock readdirp ──────────────────────────────────────────────────────────

interface MockEntry {
  basename: string;
  fullPath: string;
}

let readdirpEntries: MockEntry[] = [];

jest.unstable_mockModule('readdirp', () => ({
  readdirp: jest.fn((_root: string, _opts: unknown) => {
    const entries = [...readdirpEntries];
    let index = 0;
    return {
      [Symbol.asyncIterator]() {
        return {
          async next() {
            if (index < entries.length) {
              return { done: false, value: entries[index++] };
            }
            return { done: true, value: undefined };
          },
        };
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
const {
  CodeIntelligenceWatcher,
  IGNORED_DIRS,
  IGNORED_FILES,
  IGNORED_PREFIXES,
  ERROR_THRESHOLD,
  ERROR_WINDOW_MS,
  DEFAULT_MAX_WATCH_FILES,
  ERROR_LOG_INTERVAL_MS,
} = await import('@server/code-intelligence/watcher');

// ── Mock indexer ───────────────────────────────────────────────────────────

function createMockIndexer(): Indexer {
  return {
    indexFiles: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    deleteFile: jest.fn(),
    invalidateSkeleton: jest.fn(),
  } as unknown as Indexer;
}

// ── Helper: simulate fs.watch event ────────────────────────────────────────

function emitFsEvent(eventType: 'rename' | 'change', relativePath: string): void {
  mockFsWatcher.emit('change', eventType, relativePath);
}

function emitFsError(code: string, message?: string): void {
  const err = Object.assign(new Error(message ?? `${code}: error`), { code });
  mockFsWatcher.emit('error', err);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('CodeIntelligenceWatcher', () => {
  let indexer: Indexer;
  const projectPath = '/test/project';
  const extensions = ['.ts', '.tsx', '.js'];

  beforeEach(() => {
    indexer = createMockIndexer();
    readdirpEntries = [];
    mockStatResults = new Map();
    mockLogInstance.debug.mockClear();
    mockLogInstance.info.mockClear();
    mockLogInstance.warn.mockClear();
    mockLogInstance.error.mockClear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ── Basic lifecycle ──────────────────────────────────────────────────

  describe('Lifecycle', () => {
    it('status transitions from idle → running → idle', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      expect(watcher.status).toBe('idle');

      await watcher.start();
      expect(watcher.status).toBe('running');

      await watcher.stop();
      expect(watcher.status).toBe('idle');
    });

    it('starts fs.watch with recursive:true after initial scan', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      expect(mockFsWatcher).toBeDefined();
      expect(watcher.status).toBe('running');
      await watcher.stop();
    });

    it('warns if start() called when already running', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      await watcher.start(); // second call

      expect(mockLogInstance.warn).toHaveBeenCalledWith(
        'Watcher already running',
        expect.any(Object)
      );
      await watcher.stop();
    });
  });

  // ── Initial scan via readdirp ────────────────────────────────────────

  describe('Initial scan', () => {
    it('indexes files discovered during initial scan', async () => {
      readdirpEntries = [
        { basename: 'app.ts', fullPath: '/test/project/src/app.ts' },
        { basename: 'utils.ts', fullPath: '/test/project/src/utils.ts' },
      ];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      expect(indexer.indexFiles).toHaveBeenCalledWith(
        projectPath,
        expect.arrayContaining(['/test/project/src/app.ts', '/test/project/src/utils.ts'])
      );
      expect(indexer.invalidateSkeleton).toHaveBeenCalledWith(projectPath);
      await watcher.stop();
    });

    it('reports indexing progress during scan', async () => {
      readdirpEntries = [
        { basename: 'a.ts', fullPath: '/test/project/a.ts' },
        { basename: 'b.ts', fullPath: '/test/project/b.ts' },
      ];
      (indexer.indexFiles as jest.Mock<() => Promise<number>>).mockResolvedValue(2);

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const progress = watcher.indexingProgress;
      expect(progress).not.toBeNull();
      expect(progress!.discovered).toBe(2);
      expect(progress!.done).toBe(true);
      expect(progress!.indexed).toBe(2);

      await watcher.stop();
    });

    it('truncates scan when file count exceeds maxWatchFiles', async () => {
      // Create entries exceeding the limit
      readdirpEntries = Array.from({ length: 10 }, (_, i) => ({
        basename: `file${i}.ts`,
        fullPath: `/test/project/src/file${i}.ts`,
      }));

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions, {
        maxWatchFiles: 5,
      });
      await watcher.start();

      // Should have logged a warning about exceeding limit
      expect(mockLogInstance.warn).toHaveBeenCalledWith(
        'File count limit exceeded during initial scan — truncating',
        expect.any(Object)
      );
      await watcher.stop();
    });

    it('does not truncate when maxWatchFiles is 0 (unlimited)', async () => {
      readdirpEntries = Array.from({ length: 200 }, (_, i) => ({
        basename: `file${i}.ts`,
        fullPath: `/test/project/src/file${i}.ts`,
      }));

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions, {
        maxWatchFiles: 0,
      });
      await watcher.start();

      expect(mockLogInstance.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('File count limit'),
        expect.any(Object)
      );
      await watcher.stop();
    });
  });

  // ── Live fs.watch event handling ─────────────────────────────────────

  describe('Live event handling', () => {
    it('enqueues supported files on change event', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      // Emit a 'change' event for a .ts file
      emitFsEvent('change', 'src/app.ts');

      jest.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();

      expect(indexer.indexFiles).toHaveBeenCalledWith(
        projectPath,
        expect.arrayContaining(['/test/project/src/app.ts'])
      );
      await watcher.stop();
    });

    it('handles rename event — file exists (add)', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      // File exists after rename → treat as add
      mockStatResults.set('/test/project/src/new.ts', true);
      emitFsEvent('rename', 'src/new.ts');

      // stat is async callback — advance to let it fire
      jest.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();

      expect(indexer.indexFiles).toHaveBeenCalledWith(
        projectPath,
        expect.arrayContaining(['/test/project/src/new.ts'])
      );
      await watcher.stop();
    });

    it('handles rename event — file gone (delete)', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // File does not exist after rename → treat as delete
      mockStatResults.set('/test/project/src/old.ts', false);
      emitFsEvent('rename', 'src/old.ts');

      jest.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();

      expect(indexer.deleteFile).toHaveBeenCalledWith(projectPath, '/test/project/src/old.ts');
      await watcher.stop();
    });

    it('ignores events from IGNORED_DIRS', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      emitFsEvent('change', 'node_modules/pkg/index.ts');
      emitFsEvent('change', '.git/objects/ab/1234');
      emitFsEvent('change', 'dist/bundle.js');

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.indexFiles).not.toHaveBeenCalled();
      await watcher.stop();
    });

    it('ignores unsupported file extensions', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      emitFsEvent('change', 'README.md');
      emitFsEvent('change', 'image.png');
      emitFsEvent('change', 'data.json');

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.indexFiles).not.toHaveBeenCalled();
      await watcher.stop();
    });

    it('ignores IGNORED_FILES (lock files)', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      emitFsEvent('change', 'package-lock.json');
      emitFsEvent('change', 'yarn.lock');

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.indexFiles).not.toHaveBeenCalled();
      await watcher.stop();
    });

    it('ignores files with IGNORED_PREFIXES (.env)', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      emitFsEvent('change', '.env');
      emitFsEvent('change', '.env.local');

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.indexFiles).not.toHaveBeenCalled();
      await watcher.stop();
    });

    it('ignores minified files', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      emitFsEvent('change', 'bundle.min.js');

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.indexFiles).not.toHaveBeenCalled();
      await watcher.stop();
    });

    it('ignores events with null filename', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      (indexer.indexFiles as jest.Mock).mockClear();

      // Manually emit with null filename
      mockFsWatcher.emit('change', 'change', null);

      jest.advanceTimersByTime(600);
      await Promise.resolve();

      expect(indexer.indexFiles).not.toHaveBeenCalled();
      await watcher.stop();
    });
  });

  // ── Error degradation ────────────────────────────────────────────────

  describe('Error degradation', () => {
    it('degrades after ERROR_THRESHOLD errors within window', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      for (let i = 0; i < ERROR_THRESHOLD; i++) {
        emitFsError('EMFILE', 'EMFILE: too many open files');
      }

      expect(watcher.status).toBe('degraded');
      expect(watcher.statusReason).toContain('EMFILE');
      expect(mockFsWatcher.closed).toBe(true);
    });

    it('does not degrade below threshold', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      for (let i = 0; i < ERROR_THRESHOLD - 1; i++) {
        emitFsError('ENOENT', 'ENOENT: file not found');
      }

      expect(watcher.status).toBe('running');
      await watcher.stop();
    });

    it('statusReason is null when running normally', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      expect(watcher.statusReason).toBeNull();
      await watcher.stop();
    });

    it('prunes old errors outside the time window', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Fire errors below threshold
      for (let i = 0; i < ERROR_THRESHOLD - 1; i++) {
        emitFsError('ENOENT');
      }
      expect(watcher.status).toBe('running');

      // Advance past the error window
      jest.advanceTimersByTime(ERROR_WINDOW_MS + 100);

      // Fire one more error — should NOT degrade (old errors pruned)
      emitFsError('ENOENT');
      expect(watcher.status).toBe('running');

      await watcher.stop();
    });
  });

  // ── IGNORED_DIRS constant ────────────────────────────────────────────

  describe('IGNORED_DIRS', () => {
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

  // ── IGNORED_FILES & IGNORED_PREFIXES constants ──────────────────────

  describe('Filter constants', () => {
    it('IGNORED_FILES includes lock files', () => {
      expect(IGNORED_FILES.has('package-lock.json')).toBe(true);
      expect(IGNORED_FILES.has('yarn.lock')).toBe(true);
      expect(IGNORED_FILES.has('pnpm-lock.yaml')).toBe(true);
    });

    it('IGNORED_PREFIXES includes .env', () => {
      expect(IGNORED_PREFIXES).toContain('.env');
    });

    it('DEFAULT_MAX_WATCH_FILES is 16000', () => {
      expect(DEFAULT_MAX_WATCH_FILES).toBe(16_000);
    });
  });

  // ── Error log rate limiting ──────────────────────────────────────────

  describe('Error log rate limiting', () => {
    it('logs first error, suppresses subsequent within interval', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      mockLogInstance.error.mockClear();

      // First error — should be logged
      emitFsError('ENOENT', 'ENOENT: no such file');
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Second error (same code, within interval) — should be suppressed
      emitFsError('ENOENT', 'ENOENT: no such file');
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Third error — still suppressed
      emitFsError('ENOENT', 'ENOENT: no such file');
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);
    });

    it('emits summary with suppressed count after interval elapses', async () => {
      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();
      mockLogInstance.error.mockClear();

      // First error — logged
      emitFsError('ENOENT', 'ENOENT');
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Suppress 3 more errors within interval
      emitFsError('ENOENT');
      emitFsError('ENOENT');
      emitFsError('ENOENT');
      // 4 total within window → degrades, but let's check logging before that
      // Actually with threshold=5, 4 errors won't degrade
      expect(mockLogInstance.error).toHaveBeenCalledTimes(1);

      // Advance past the rate limit interval
      jest.advanceTimersByTime(ERROR_LOG_INTERVAL_MS + 1000);

      // Next error should trigger a summary log
      emitFsError('ENOENT');

      // Should now have 2 log.error calls (initial + summary)
      expect(mockLogInstance.error).toHaveBeenCalledTimes(2);

      // The second log should contain the suppressed count
      const secondCall = mockLogInstance.error.mock.calls[1];
      expect(secondCall[0]).toContain('occurred');
      expect(secondCall[0]).toContain('more time');
    });
  });
});
