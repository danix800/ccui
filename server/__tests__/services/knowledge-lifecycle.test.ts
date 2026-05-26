/**
 * Unit tests for knowledge-lifecycle service.
 * Mocks knowledgeDb, runKnowledgeCleanup, knowledgeRepo, and logger.
 * Tests startup behavior, stale-trigger logic, and status reporting.
 */

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockGetConfig = jest.fn<() => { value: number } | null>();
const mockSetConfig = jest.fn<(key: string, value: unknown, source: string) => void>();
const mockTakeMetricsSnapshot = jest.fn<() => void>();

jest.unstable_mockModule('@server/database/knowledge', () => ({
  knowledgeDb: {
    getConfig: mockGetConfig,
    setConfig: mockSetConfig,
    takeMetricsSnapshot: mockTakeMetricsSnapshot,
  },
}));

const mockRunKnowledgeCleanup = jest.fn<
  () => {
    decayed: number;
    deprecated: number;
    purgedDeprecated: number;
    purgedDeleted: number;
    resolved: number;
  }
>();

jest.unstable_mockModule('@server/jobs/knowledge-cleanup', () => ({
  runKnowledgeCleanup: mockRunKnowledgeCleanup,
}));

const mockReseedIfChanged = jest.fn<() => void>();

jest.unstable_mockModule('@server/repositories/knowledge', () => ({
  default: {
    reseedIfChanged: mockReseedIfChanged,
  },
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// ── Dynamic import after mocking ─────────────────────────────────────────────

const { default: knowledgeLifecycle } = await import('@server/services/knowledge-lifecycle');

// ── Helpers ───────────────────────────────────────────────────────────────────

const ZERO_STATS = {
  decayed: 0,
  deprecated: 0,
  resolved: 0,
  merged: 0,
  conflictsDetected: 0,
  normalized: 0,
  purgedDeprecated: 0,
  purgedDeleted: 0,
};

const SOME_STATS = {
  decayed: 3,
  deprecated: 1,
  resolved: 5,
  merged: 0,
  conflictsDetected: 0,
  normalized: 0,
  purgedDeprecated: 2,
  purgedDeleted: 0,
};

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

function makeStale(): void {
  // Value of 0 means last run was epoch — well over 24h ago
  mockGetConfig.mockReturnValue({ value: 0 });
}

function makeFresh(): void {
  // Value of now - 1s means last run was 1 second ago
  mockGetConfig.mockReturnValue({ value: Date.now() - 1000 });
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('KnowledgeLifecycleService', () => {
  beforeEach(() => {
    mockGetConfig.mockReset();
    mockSetConfig.mockReset();
    mockTakeMetricsSnapshot.mockReset();
    mockRunKnowledgeCleanup.mockReset();
    mockReseedIfChanged.mockReset();

    makeStale();
    mockRunKnowledgeCleanup.mockReturnValue(ZERO_STATS);
  });

  afterEach(() => {
    knowledgeLifecycle.stop();
  });

  // ── start() ────────────────────────────────────────────────────────────────

  describe('start()', () => {
    it('calls reseedIfChanged on startup', () => {
      knowledgeLifecycle.start();
      expect(mockReseedIfChanged).toHaveBeenCalledTimes(1);
    });

    it('triggers cleanup when last run is stale', () => {
      makeStale();
      knowledgeLifecycle.start();
      expect(mockRunKnowledgeCleanup).toHaveBeenCalledTimes(1);
    });

    it('skips cleanup when last run is fresh', () => {
      makeFresh();
      knowledgeLifecycle.start();
      expect(mockRunKnowledgeCleanup).not.toHaveBeenCalled();
    });

    it('persists last-cleanup timestamp to DB after running', () => {
      makeStale();
      knowledgeLifecycle.start();
      expect(mockSetConfig).toHaveBeenCalledTimes(1);
      const [key, _value, source] = mockSetConfig.mock.calls[0] as unknown as [
        string,
        number,
        string,
      ];
      expect(key).toBe('last_cleanup_at');
      expect(source).toBe('auto');
    });

    it('takes a metrics snapshot after running cleanup', () => {
      makeStale();
      knowledgeLifecycle.start();
      expect(mockTakeMetricsSnapshot).toHaveBeenCalledTimes(1);
    });
  });

  // ── stop() ─────────────────────────────────────────────────────────────────

  describe('stop()', () => {
    it('does not throw when called without starting', () => {
      expect(() => knowledgeLifecycle.stop()).not.toThrow();
    });

    it('stops cleanly after start', () => {
      knowledgeLifecycle.start();
      expect(() => knowledgeLifecycle.stop()).not.toThrow();
    });

    it('can be stopped multiple times', () => {
      knowledgeLifecycle.start();
      knowledgeLifecycle.stop();
      expect(() => knowledgeLifecycle.stop()).not.toThrow();
    });
  });

  // ── triggerIfStale() ───────────────────────────────────────────────────────

  describe('triggerIfStale()', () => {
    it('runs cleanup when elapsed > 24h', () => {
      mockGetConfig.mockReturnValue({ value: Date.now() - CLEANUP_INTERVAL_MS - 1000 });
      knowledgeLifecycle.triggerIfStale();
      expect(mockRunKnowledgeCleanup).toHaveBeenCalledTimes(1);
    });

    it('skips cleanup when elapsed <= 24h', () => {
      mockGetConfig.mockReturnValue({ value: Date.now() - 1000 });
      knowledgeLifecycle.triggerIfStale();
      expect(mockRunKnowledgeCleanup).not.toHaveBeenCalled();
    });

    it('runs cleanup when config returns null (never run)', () => {
      mockGetConfig.mockReturnValue(null);
      knowledgeLifecycle.triggerIfStale();
      expect(mockRunKnowledgeCleanup).toHaveBeenCalledTimes(1);
    });

    it('handles getConfig returning value = 0 (epoch)', () => {
      mockGetConfig.mockReturnValue({ value: 0 });
      knowledgeLifecycle.triggerIfStale();
      expect(mockRunKnowledgeCleanup).toHaveBeenCalledTimes(1);
    });
  });

  // ── getStatus() ────────────────────────────────────────────────────────────

  describe('getStatus()', () => {
    it('returns expected shape with null fields initially', () => {
      // Reset any prior test state by using a fresh status check.
      // Note: singleton state may persist across tests in the same file.
      const status = knowledgeLifecycle.getStatus();
      expect(status).toHaveProperty('lastRunAt');
      expect(status).toHaveProperty('lastRunResult');
      expect(status).toHaveProperty('lastRunStats');
      expect(status).toHaveProperty('lastRunDurationMs');
      expect(status).toHaveProperty('nextRunAt');
      expect(status).toHaveProperty('isRunning');
      expect(status.isRunning).toBe(false);
    });

    it('nextRunAt is in the future', () => {
      const status = knowledgeLifecycle.getStatus();
      expect(status.nextRunAt).toBeGreaterThan(Date.now());
    });

    it('records success after cleanup runs', () => {
      makeStale();
      mockRunKnowledgeCleanup.mockReturnValue(SOME_STATS);
      knowledgeLifecycle.triggerIfStale();

      const status = knowledgeLifecycle.getStatus();
      expect(status.lastRunResult).toBe('success');
      expect(status.lastRunStats).toEqual(SOME_STATS);
      expect(status.lastRunAt).toBeGreaterThan(0);
      expect(status.lastRunDurationMs).toBeGreaterThanOrEqual(0);
    });

    it('records error when cleanup throws', () => {
      makeStale();
      mockRunKnowledgeCleanup.mockImplementation(() => {
        throw new Error('cleanup failed');
      });
      knowledgeLifecycle.triggerIfStale();

      const status = knowledgeLifecycle.getStatus();
      expect(status.lastRunResult).toBe('error');
    });

    it('isRunning is false after cleanup completes', () => {
      makeStale();
      knowledgeLifecycle.triggerIfStale();
      const status = knowledgeLifecycle.getStatus();
      expect(status.isRunning).toBe(false);
    });

    it('returns a copy of status (mutation does not affect internal state)', () => {
      const status = knowledgeLifecycle.getStatus();
      (status as unknown as Record<string, unknown>).isRunning = true;
      const status2 = knowledgeLifecycle.getStatus();
      expect(status2.isRunning).toBe(false);
    });
  });
});
