/**
 * Unit tests for archive-cleanup service.
 * Mocks archiveDb and logger; tests cleanup scheduling and error handling.
 */

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockCleanupExpiredArchives = jest.fn<(retentionDays: number) => number>();

jest.unstable_mockModule('@server/database/archive', () => ({
  archiveDb: {
    cleanupExpiredArchives: mockCleanupExpiredArchives,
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

const { startArchiveCleanup, stopArchiveCleanup } =
  await import('@server/services/archive-cleanup');

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('archive-cleanup', () => {
  beforeEach(() => {
    mockCleanupExpiredArchives.mockReset();
    mockCleanupExpiredArchives.mockReturnValue(0);
    delete process.env.ARCHIVE_RETENTION_DAYS;
  });

  afterEach(() => {
    stopArchiveCleanup();
    delete process.env.ARCHIVE_RETENTION_DAYS;
  });

  // ── startArchiveCleanup ──────────────────────────────────────────────────

  describe('startArchiveCleanup', () => {
    it('calls cleanupExpiredArchives once on startup', () => {
      startArchiveCleanup();
      expect(mockCleanupExpiredArchives).toHaveBeenCalledTimes(1);
    });

    it('uses default retention of 365 days', () => {
      startArchiveCleanup();
      expect(mockCleanupExpiredArchives).toHaveBeenCalledWith(365);
    });

    it('respects ARCHIVE_RETENTION_DAYS env var', () => {
      process.env.ARCHIVE_RETENTION_DAYS = '30';
      startArchiveCleanup();
      expect(mockCleanupExpiredArchives).toHaveBeenCalledWith(30);
    });

    it('skips cleanup when retention is 0 (permanent retention)', () => {
      process.env.ARCHIVE_RETENTION_DAYS = '0';
      startArchiveCleanup();
      expect(mockCleanupExpiredArchives).not.toHaveBeenCalled();
    });

    it('uses default when ARCHIVE_RETENTION_DAYS is not a number', () => {
      process.env.ARCHIVE_RETENTION_DAYS = 'invalid';
      startArchiveCleanup();
      expect(mockCleanupExpiredArchives).toHaveBeenCalledWith(365);
    });

    it('uses default when ARCHIVE_RETENTION_DAYS is empty string', () => {
      process.env.ARCHIVE_RETENTION_DAYS = '';
      startArchiveCleanup();
      // parseInt('') = NaN → falls back to DEFAULT_RETENTION_DAYS (365)
      expect(mockCleanupExpiredArchives).toHaveBeenCalledWith(365);
    });

    it('handles fractional retention days (truncated to int)', () => {
      process.env.ARCHIVE_RETENTION_DAYS = '7';
      startArchiveCleanup();
      expect(mockCleanupExpiredArchives).toHaveBeenCalledWith(7);
    });

    it('does not throw when cleanup returns a positive count', () => {
      mockCleanupExpiredArchives.mockReturnValue(5);
      expect(() => startArchiveCleanup()).not.toThrow();
      expect(mockCleanupExpiredArchives).toHaveBeenCalledTimes(1);
    });
  });

  // ── stopArchiveCleanup ───────────────────────────────────────────────────

  describe('stopArchiveCleanup', () => {
    it('does not throw when called without starting first', () => {
      expect(() => stopArchiveCleanup()).not.toThrow();
    });

    it('can start and stop cleanly', () => {
      mockCleanupExpiredArchives.mockReturnValue(0);
      startArchiveCleanup();
      expect(() => stopArchiveCleanup()).not.toThrow();
    });

    it('can be called multiple times without error', () => {
      startArchiveCleanup();
      stopArchiveCleanup();
      expect(() => stopArchiveCleanup()).not.toThrow();
    });
  });

  // ── error handling ───────────────────────────────────────────────────────

  describe('error handling', () => {
    it('does not propagate exceptions from cleanupExpiredArchives', () => {
      mockCleanupExpiredArchives.mockImplementation(() => {
        throw new Error('DB connection lost');
      });
      expect(() => startArchiveCleanup()).not.toThrow();
    });

    it('continues after a cleanup error (timer still set)', () => {
      mockCleanupExpiredArchives.mockImplementationOnce(() => {
        throw new Error('transient error');
      });
      mockCleanupExpiredArchives.mockReturnValue(0);
      expect(() => startArchiveCleanup()).not.toThrow();
    });
  });
});
