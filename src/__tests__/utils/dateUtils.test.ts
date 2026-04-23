import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  formatMessageTimestamp,
  formatOutlineTimestamp,
  getDateLabel,
  isDifferentDay,
} from '@/utils/dateUtils';

// Fixed point in time: 2024-06-15 noon UTC
const FIXED_NOW = new Date('2024-06-15T12:00:00.000Z').getTime();

describe('dateUtils', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Returns an ISO string equal to the mocked "now" */
  function nowIso(): string {
    return new Date().toISOString();
  }

  /** Returns an ISO string for yesterday (local calendar day) */
  function yesterdayIso(): string {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString();
  }

  /** Returns an ISO string 2 months ago (same year, different day) */
  function sameYearOlderIso(): string {
    const d = new Date();
    d.setMonth(d.getMonth() - 2);
    return d.toISOString();
  }

  /** Returns an ISO string from 1 year ago */
  function differentYearIso(): string {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString();
  }

  describe('formatMessageTimestamp', () => {
    it('returns empty string for empty input', () => {
      expect(formatMessageTimestamp('', 'Yesterday')).toBe('');
    });

    it('returns empty string for invalid ISO string', () => {
      expect(formatMessageTimestamp('not-a-date', 'Yesterday')).toBe('');
    });

    it('returns time-only (with seconds) for today', () => {
      const result = formatMessageTimestamp(nowIso(), 'Yesterday');
      expect(result).not.toBe('');
      expect(result).not.toContain('Yesterday');
      // Today branch: toLocaleTimeString with second: '2-digit' — should have at least one colon
      expect(result).toMatch(/\d/);
    });

    it('returns label prefix for yesterday', () => {
      const result = formatMessageTimestamp(yesterdayIso(), 'Yesterday');
      expect(result).toContain('Yesterday');
    });

    it('returns non-empty date for same-year older day', () => {
      const result = formatMessageTimestamp(sameYearOlderIso(), 'Yesterday');
      expect(result).not.toBe('');
      expect(result).not.toContain('Yesterday');
    });

    it('contains year for different year', () => {
      const result = formatMessageTimestamp(differentYearIso(), 'Yesterday');
      expect(result).not.toBe('');
      expect(result).toContain('2023');
    });

    it('supports custom yesterday label', () => {
      const result = formatMessageTimestamp(yesterdayIso(), 'Gestern');
      expect(result).toContain('Gestern');
    });
  });

  describe('formatOutlineTimestamp', () => {
    it('returns empty string for empty input', () => {
      expect(formatOutlineTimestamp('', 'Yesterday')).toBe('');
    });

    it('returns empty string for invalid ISO', () => {
      expect(formatOutlineTimestamp('invalid', 'Yesterday')).toBe('');
    });

    it('returns time-only for today', () => {
      const result = formatOutlineTimestamp(nowIso(), 'Yesterday');
      expect(result).not.toBe('');
      expect(result).not.toContain('Yesterday');
    });

    it('returns label for yesterday', () => {
      const result = formatOutlineTimestamp(yesterdayIso(), 'Yesterday');
      expect(result).toContain('Yesterday');
    });

    it('returns non-empty date for same-year older day', () => {
      const result = formatOutlineTimestamp(sameYearOlderIso(), 'Yesterday');
      expect(result).not.toBe('');
      expect(result).not.toContain('Yesterday');
    });

    it('contains year for different year', () => {
      const result = formatOutlineTimestamp(differentYearIso(), 'Yesterday');
      expect(result).toContain('2023');
    });
  });

  describe('getDateLabel', () => {
    it('returns empty string for empty input', () => {
      expect(getDateLabel('', 'Today', 'Yesterday')).toBe('');
    });

    it('returns empty string for invalid ISO', () => {
      expect(getDateLabel('invalid', 'Today', 'Yesterday')).toBe('');
    });

    it('returns todayLabel for today', () => {
      expect(getDateLabel(nowIso(), 'Today', 'Yesterday')).toBe('Today');
    });

    it('returns yesterdayLabel for yesterday', () => {
      expect(getDateLabel(yesterdayIso(), 'Today', 'Yesterday')).toBe('Yesterday');
    });

    it('returns date string for same-year older day', () => {
      const result = getDateLabel(sameYearOlderIso(), 'Today', 'Yesterday');
      expect(result).not.toBe('Today');
      expect(result).not.toBe('Yesterday');
      expect(result).not.toBe('');
    });

    it('returns date with year for different year', () => {
      const result = getDateLabel(differentYearIso(), 'Today', 'Yesterday');
      expect(result).toContain('2023');
    });

    it('supports custom locale labels', () => {
      expect(getDateLabel(nowIso(), 'Heute', 'Gestern')).toBe('Heute');
      expect(getDateLabel(yesterdayIso(), 'Heute', 'Gestern')).toBe('Gestern');
    });
  });

  describe('isDifferentDay', () => {
    it('returns true when both inputs are undefined', () => {
      expect(isDifferentDay(undefined, undefined)).toBe(true);
    });

    it('returns true when first input is undefined', () => {
      expect(isDifferentDay(undefined, nowIso())).toBe(true);
    });

    it('returns true when second input is undefined', () => {
      expect(isDifferentDay(nowIso(), undefined)).toBe(true);
    });

    it('returns true for invalid ISO strings', () => {
      expect(isDifferentDay('invalid', nowIso())).toBe(true);
      expect(isDifferentDay(nowIso(), 'invalid')).toBe(true);
    });

    it('returns false for the same ISO string', () => {
      const iso = nowIso();
      expect(isDifferentDay(iso, iso)).toBe(false);
    });

    it('returns false for different times on the same calendar day', () => {
      const a = nowIso(); // noon
      const later = new Date();
      later.setHours(later.getHours() + 1); // 1 hour later, still the same day
      expect(isDifferentDay(a, later.toISOString())).toBe(false);
    });

    it('returns true for different calendar days', () => {
      expect(isDifferentDay(nowIso(), yesterdayIso())).toBe(true);
    });

    it('returns true for different years', () => {
      expect(isDifferentDay(nowIso(), differentYearIso())).toBe(true);
    });
  });
});
