/**
 * Unit tests for the smart truncation logic in post-tool-truncation.
 *
 * These tests cover the pure truncation functions independently of the
 * PostToolUse hook and SDK integration.
 */

import { describe, expect, it, jest, afterEach } from '@jest/globals';

// Mock the logger before importing the module under test
jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  }),
}));

const { truncateText, truncateJSON, truncateToolResponse, getThresholdBytes } =
  await import('@server/claude-sdk/post-tool-truncation');

describe('post-tool-truncation', () => {
  describe('getThresholdBytes', () => {
    const originalEnv = process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD;

    afterEach(() => {
      if (originalEnv === undefined) {
        delete process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD;
      } else {
        process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD = originalEnv;
      }
    });

    it('returns default when env not set', () => {
      delete process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD;
      expect(getThresholdBytes()).toBe(20_000);
    });

    it('returns env value when set', () => {
      process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD = '50000';
      expect(getThresholdBytes()).toBe(50_000);
    });

    it('returns default for invalid env value', () => {
      process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD = 'not-a-number';
      expect(getThresholdBytes()).toBe(20_000);
    });
  });

  describe('truncateText', () => {
    it('returns text unchanged when under threshold', () => {
      const text = 'short text';
      expect(truncateText(text, 100)).toBe(text);
    });

    it('truncates long text with line-level truncation', () => {
      const lines = Array.from({ length: 100 }, (_, i) => `line ${i}: ${'x'.repeat(50)}`);
      const text = lines.join('\n');
      const result = truncateText(text, 2000);

      expect(result.length).toBeLessThan(text.length);
      expect(result).toContain('lines truncated');
      expect(result).toContain('line 0:'); // head preserved
    });

    it('truncates with byte-level fallback for few very long lines', () => {
      const text = ['a'.repeat(5000), 'b'.repeat(5000)].join('\n');
      const result = truncateText(text, 2000);

      expect(result.length).toBeLessThan(text.length);
      expect(result).toContain('chars truncated');
    });

    it('preserves tail content', () => {
      const lines = Array.from({ length: 50 }, (_, i) => `line-${i}-${'x'.repeat(100)}`);
      const text = lines.join('\n');
      const result = truncateText(text, 2000);

      // Should contain some lines from the end
      expect(result).toContain('line-49');
    });
  });

  describe('truncateJSON', () => {
    it('truncates large arrays', () => {
      const arr = Array.from({ length: 100 }, (_, i) => ({
        id: i,
        name: `item-${i}`,
        data: 'x'.repeat(200),
      }));
      const result = truncateJSON(arr, 5000);

      expect(Array.isArray(result)).toBe(true);
      const resultArr = result as unknown[];
      expect(resultArr.length).toBeLessThan(arr.length);
      // Last item should be the truncation marker
      expect(resultArr[resultArr.length - 1]).toMatch(/more items/);
    });

    it('truncates large string values in objects', () => {
      const obj = {
        id: 123,
        content: 'x'.repeat(10000),
        summary: 'short',
      };
      const result = truncateJSON(obj, 2000) as Record<string, unknown>;

      expect(result.id).toBe(123);
      expect(result.summary).toBe('short');
      expect(typeof result.content).toBe('string');
      expect((result.content as string).length).toBeLessThan(10000);
    });

    it('passes through small values unchanged', () => {
      const obj = { a: 1, b: 'hi' };
      expect(truncateJSON(obj, 10000)).toEqual(obj);
    });

    it('passes through non-object primitives', () => {
      expect(truncateJSON(42, 100)).toBe(42);
      expect(truncateJSON(true, 100)).toBe(true);
      expect(truncateJSON(null, 100)).toBeNull();
    });

    it('handles small arrays by truncating individual items', () => {
      const arr = [{ data: 'x'.repeat(5000) }, { data: 'y'.repeat(5000) }];
      const result = truncateJSON(arr, 2000) as Array<{ data: string }>;

      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(2);
      // Each item's data should be truncated
      expect(result[0].data.length).toBeLessThan(5000);
    });

    it('handles nested objects', () => {
      const obj = {
        outer: {
          inner: 'x'.repeat(10000),
        },
      };
      const result = truncateJSON(obj, 2000) as Record<string, unknown>;

      expect(result.outer).toBeDefined();
      const inner = (result.outer as Record<string, unknown>).inner as string;
      expect(inner.length).toBeLessThan(10000);
    });
  });

  describe('truncateToolResponse', () => {
    it('returns null when response is under threshold', () => {
      expect(truncateToolResponse('small response', 20000)).toBeNull();
    });

    it('returns null for empty response', () => {
      expect(truncateToolResponse('', 20000)).toBeNull();
    });

    it('truncates string response', () => {
      const bigText = 'x'.repeat(30000);
      const result = truncateToolResponse(bigText, 20000);

      expect(result).not.toBeNull();
      expect(result!.originalSize).toBe(30000);
      expect(result!.truncatedSize).toBeLessThan(30000);
    });

    it('truncates JSON string response by parsing first', () => {
      const data = Array.from({ length: 100 }, (_, i) => ({ id: i, text: 'x'.repeat(500) }));
      const jsonStr = JSON.stringify(data);
      const result = truncateToolResponse(jsonStr, 5000);

      expect(result).not.toBeNull();
      expect(result!.truncatedSize).toBeLessThan(result!.originalSize);
      // Result should still be valid JSON string
      expect(() => JSON.parse(result!.truncated as string)).not.toThrow();
    });

    it('truncates structured response (non-string)', () => {
      const data = Array.from({ length: 100 }, (_, i) => ({ id: i, text: 'x'.repeat(500) }));
      const result = truncateToolResponse(data, 5000);

      expect(result).not.toBeNull();
      expect(result!.truncatedSize).toBeLessThan(result!.originalSize);
    });

    it('returns correct size metrics', () => {
      const bigText = 'a'.repeat(50000);
      const result = truncateToolResponse(bigText, 20000);

      expect(result).not.toBeNull();
      expect(result!.originalSize).toBe(50000);
      expect(result!.truncatedSize).toBeGreaterThan(0);
      expect(result!.truncatedSize).toBeLessThanOrEqual(25000); // should be reasonably close to threshold
    });
  });
});
