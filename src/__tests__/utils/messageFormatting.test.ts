import { describe, it, expect } from 'vitest';

import { formatUsageLimitText } from '@/utils/messageFormatting';

describe('messageFormatting - formatUsageLimitText', () => {
  describe('non-string passthrough', () => {
    it('returns null unchanged', () => {
      expect(formatUsageLimitText(null)).toBeNull();
    });

    it('returns number unchanged', () => {
      expect(formatUsageLimitText(42)).toBe(42);
    });

    it('returns object reference unchanged', () => {
      const obj = { key: 'value' };
      expect(formatUsageLimitText(obj)).toBe(obj);
    });

    it('returns undefined unchanged', () => {
      expect(formatUsageLimitText(undefined)).toBeUndefined();
    });
  });

  describe('plain string passthrough', () => {
    it('returns unmatched strings unchanged', () => {
      expect(formatUsageLimitText('hello world')).toBe('hello world');
      expect(formatUsageLimitText('')).toBe('');
      expect(formatUsageLimitText('Regular error message')).toBe('Regular error message');
    });
  });

  describe('epoch timestamp format', () => {
    it('converts epoch seconds usage limit message to readable text', () => {
      // 1718445600 seconds ≈ June 15, 2024
      const input = 'Claude AI usage limit reached|1718445600';
      const result = formatUsageLimitText(input) as string;
      expect(typeof result).toBe('string');
      expect(result).toContain('Claude usage limit reached');
      expect(result).toContain('reset at');
      expect(result).not.toContain('|1718445600');
    });

    it('converts epoch milliseconds usage limit message', () => {
      const input = 'Claude AI usage limit reached|1718445600000';
      const result = formatUsageLimitText(input) as string;
      expect(result).toContain('reset at');
      expect(result).not.toContain('|1718445600000');
    });

    it('includes GMT offset in output', () => {
      const input = 'Claude AI usage limit reached|1718445600';
      const result = formatUsageLimitText(input) as string;
      expect(result).toMatch(/GMT[+-]/);
    });

    it('includes a readable date in output', () => {
      // 1718452800 seconds = 2024-06-15 12:00:00 UTC
      const input = 'Claude AI usage limit reached|1718452800';
      const result = formatUsageLimitText(input) as string;
      expect(result).toContain('2024');
      const months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];
      expect(months.some((m) => result.includes(m))).toBe(true);
    });

    it('ignores non-finite epoch timestamps', () => {
      // "abc" is not a valid number
      const input = 'Claude AI usage limit reached|abc';
      const result = formatUsageLimitText(input) as string;
      // Should be returned as-is since parseInt('abc') is NaN
      expect(result).toContain('Claude AI usage limit reached|abc');
    });

    it('preserves surrounding text', () => {
      const input = 'Error: Claude AI usage limit reached|1718445600. Please wait.';
      const result = formatUsageLimitText(input) as string;
      expect(result).toContain('Error:');
      expect(result).toContain('Please wait.');
    });
  });

  describe('UTC time format', () => {
    it('converts AM UTC time to local time', () => {
      const input = 'You can continue at 5:39 AM UTC.';
      const result = formatUsageLimitText(input) as string;
      expect(typeof result).toBe('string');
      expect(result).not.toContain('5:39 AM UTC');
    });

    it('converts PM UTC time to local time', () => {
      const input = 'You can continue at 10:30 PM UTC.';
      const result = formatUsageLimitText(input) as string;
      expect(result).not.toContain('10:30 PM UTC');
    });

    it('converts midnight (12:00 AM UTC) correctly', () => {
      const input = 'Retry after 12:00 AM UTC.';
      const result = formatUsageLimitText(input) as string;
      expect(result).not.toContain('12:00 AM UTC');
    });

    it('converts noon (12:00 PM UTC) correctly', () => {
      const input = 'Retry after 12:00 PM UTC.';
      const result = formatUsageLimitText(input) as string;
      expect(result).not.toContain('12:00 PM UTC');
    });

    it('preserves surrounding text when converting UTC time', () => {
      const input = 'Error: You can continue at 5:39 AM UTC. Thank you.';
      const result = formatUsageLimitText(input) as string;
      expect(result).toContain('Error:');
      expect(result).toContain('Thank you.');
    });
  });
});
