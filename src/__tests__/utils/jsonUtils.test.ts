import { describe, it, expect } from 'vitest';

import { safeJsonParse, parseJsonOrNull } from '@/utils/jsonUtils';

describe('safeJsonParse', () => {
  it('parses valid JSON and returns success', () => {
    const result = safeJsonParse('{"key": "value"}');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ key: 'value' });
    }
  });

  it('parses arrays', () => {
    const result = safeJsonParse('[1, 2, 3]');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual([1, 2, 3]);
    }
  });

  it('parses primitives', () => {
    expect(safeJsonParse('"hello"')).toEqual({ success: true, data: 'hello' });
    expect(safeJsonParse('42')).toEqual({ success: true, data: 42 });
    expect(safeJsonParse('true')).toEqual({ success: true, data: true });
    expect(safeJsonParse('null')).toEqual({ success: true, data: null });
  });

  it('returns error for invalid JSON', () => {
    const result = safeJsonParse('not json at all');
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBeInstanceOf(Error);
    }
  });

  it('returns error for empty string', () => {
    const result = safeJsonParse('');
    expect(result.success).toBe(false);
  });

  it('returns error for truncated JSON', () => {
    const result = safeJsonParse('{"key": "val');
    expect(result.success).toBe(false);
  });

  it('supports generic type parameter', () => {
    interface User {
      name: string;
      age: number;
    }
    const result = safeJsonParse<User>('{"name": "Alice", "age": 30}');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe('Alice');
      expect(result.data.age).toBe(30);
    }
  });
});

describe('parseJsonOrNull', () => {
  it('returns parsed data for valid JSON', () => {
    expect(parseJsonOrNull('{"a": 1}')).toEqual({ a: 1 });
    expect(parseJsonOrNull('[1, 2]')).toEqual([1, 2]);
    expect(parseJsonOrNull('"hello"')).toBe('hello');
  });

  it('returns null for invalid JSON', () => {
    expect(parseJsonOrNull('invalid')).toBeNull();
    expect(parseJsonOrNull('')).toBeNull();
    expect(parseJsonOrNull('{')).toBeNull();
  });
});
