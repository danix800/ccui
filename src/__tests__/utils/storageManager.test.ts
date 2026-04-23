import { beforeEach, describe, expect, it, vi } from 'vitest';

import { safeLocalStorage, storageManager } from '@/utils/storageManager';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// ---------------------------------------------------------------------------
// storageManager
// ---------------------------------------------------------------------------

describe('storageManager', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('getItem', () => {
    it('returns null for a missing key', () => {
      expect(storageManager.getItem('nonexistent')).toBeNull();
    });

    it('returns null for an empty string value', () => {
      localStorage.setItem('key', '');
      expect(storageManager.getItem('key')).toBeNull();
    });

    it('returns parsed JSON value for a plain object', () => {
      localStorage.setItem('key', JSON.stringify({ foo: 'bar' }));
      const result = storageManager.getItem<{ foo: string }>('key');
      expect(result?.foo).toBe('bar');
    });

    it('returns parsed array value', () => {
      localStorage.setItem('key', JSON.stringify([1, 2, 3]));
      expect(storageManager.getItem('key')).toEqual([1, 2, 3]);
    });

    it('returns raw string when value is not valid JSON', () => {
      localStorage.setItem('key', 'plain string');
      expect(storageManager.getItem('key')).toBe('plain string');
    });

    it('enters the _storageTimestamp branch when the field is present', () => {
      // When _storageTimestamp is present but _isWrapped is absent/false,
      // the production code returns `record as T` (which still has _storageTimestamp).
      // This test verifies the actual production behaviour.
      localStorage.setItem('key', JSON.stringify({ foo: 'bar', _storageTimestamp: 99999 }));
      const result = storageManager.getItem<Record<string, unknown>>('key');
      expect(result?.foo).toBe('bar');
      expect(result?._storageTimestamp).toBe(99999);
    });

    it('unwraps _isWrapped values by returning the nested value property', () => {
      localStorage.setItem(
        'key',
        JSON.stringify({ _isWrapped: true, value: 42, _storageTimestamp: 99999 })
      );
      // _isWrapped truthy → return data.value (timestamp stripped in this branch)
      expect(storageManager.getItem<number>('key')).toBe(42);
    });
  });

  describe('getRaw', () => {
    it('returns the raw string stored', () => {
      localStorage.setItem('key', 'raw value');
      expect(storageManager.getRaw('key')).toBe('raw value');
    });

    it('returns null for a missing key', () => {
      expect(storageManager.getRaw('nonexistent')).toBeNull();
    });

    it('returns a JSON string unchanged', () => {
      const json = JSON.stringify({ x: 1 });
      localStorage.setItem('key', json);
      expect(storageManager.getRaw('key')).toBe(json);
    });
  });

  describe('setItem', () => {
    it('stores string values directly without JSON wrapping', () => {
      storageManager.setItem('key', 'hello');
      expect(localStorage.getItem('key')).toBe('hello');
    });

    it('stores objects as JSON with a _storageTimestamp', () => {
      storageManager.setItem('key', { foo: 'bar' });
      const stored = JSON.parse(localStorage.getItem('key')!);
      expect(stored.foo).toBe('bar');
      expect(typeof stored._storageTimestamp).toBe('number');
    });

    it('preserves all object fields through a round-trip', () => {
      storageManager.setItem('key', { name: 'test', count: 5 });
      const result = storageManager.getItem<Record<string, unknown>>('key');
      expect(result?.name).toBe('test');
      expect(result?.count).toBe(5);
    });

    it('skips timestamp for the protected key auth-token', () => {
      storageManager.setItem('auth-token', { token: 'abc' });
      const stored = JSON.parse(localStorage.getItem('auth-token')!);
      expect(stored.token).toBe('abc');
      expect(stored._storageTimestamp).toBeUndefined();
    });

    it('skips timestamp for the protected key theme', () => {
      storageManager.setItem('theme', { dark: true });
      const stored = JSON.parse(localStorage.getItem('theme')!);
      expect(stored.dark).toBe(true);
      expect(stored._storageTimestamp).toBeUndefined();
    });

    it('skips timestamp when skipTimestamp option is true', () => {
      storageManager.setItem('key', { foo: 'bar' }, { skipTimestamp: true });
      const stored = JSON.parse(localStorage.getItem('key')!);
      expect(stored.foo).toBe('bar');
      expect(stored._storageTimestamp).toBeUndefined();
    });

    it('returns true on success', () => {
      expect(storageManager.setItem('key', 'value')).toBe(true);
    });

    it('handles non-string primitives by wrapping them', () => {
      // Numbers are not strings, so they become { value: number, _storageTimestamp }
      storageManager.setItem('key', 42);
      const stored = JSON.parse(localStorage.getItem('key')!);
      expect(stored.value).toBe(42);
    });

    it('triggers proactive cleanup when storage is near the threshold', () => {
      // Fill storage to above 80 % of ESTIMATED_QUOTA (5 MB)
      const bigValue = 'x'.repeat(2 * 1024 * 1024); // 2 MB
      localStorage.setItem('draft_input_a', bigValue);
      localStorage.setItem('draft_input_b', bigValue);

      // This write should trigger the pre-write cleanup path without throwing
      const result = storageManager.setItem('trigger', 'data');
      expect(result).toBe(true);
    });
  });

  describe('setRaw', () => {
    it('stores a raw string value', () => {
      storageManager.setRaw('key', 'raw value');
      expect(localStorage.getItem('key')).toBe('raw value');
    });

    it('returns true on success', () => {
      expect(storageManager.setRaw('key', 'value')).toBe(true);
    });

    it('overwrites an existing value', () => {
      localStorage.setItem('key', 'old');
      storageManager.setRaw('key', 'new');
      expect(localStorage.getItem('key')).toBe('new');
    });
  });

  describe('removeItem', () => {
    it('removes an existing item', () => {
      localStorage.setItem('key', 'value');
      storageManager.removeItem('key');
      expect(localStorage.getItem('key')).toBeNull();
    });

    it('returns true on success', () => {
      localStorage.setItem('key', 'value');
      expect(storageManager.removeItem('key')).toBe(true);
    });

    it('returns true even when the key does not exist', () => {
      expect(storageManager.removeItem('nonexistent')).toBe(true);
    });
  });

  describe('getUsage', () => {
    it('returns an object with the expected shape', () => {
      const usage = storageManager.getUsage();
      expect(usage).toHaveProperty('used');
      expect(usage).toHaveProperty('total');
      expect(usage).toHaveProperty('percentage');
      expect(usage).toHaveProperty('formatted.used');
      expect(usage).toHaveProperty('formatted.total');
    });

    it('returns numeric values for used, total and percentage', () => {
      const usage = storageManager.getUsage();
      expect(typeof usage.used).toBe('number');
      expect(typeof usage.total).toBe('number');
      expect(typeof usage.percentage).toBe('number');
    });

    it('returns string values for formatted fields', () => {
      const usage = storageManager.getUsage();
      expect(typeof usage.formatted.used).toBe('string');
      expect(typeof usage.formatted.total).toBe('string');
    });

    it('reports zero usage on an empty localStorage', () => {
      const usage = storageManager.getUsage();
      expect(usage.used).toBe(0);
      expect(usage.percentage).toBe(0);
    });

    it('reflects stored data in the usage calculation', () => {
      const before = storageManager.getUsage().used;
      localStorage.setItem('largeKey', 'x'.repeat(500));
      const after = storageManager.getUsage().used;
      expect(after).toBeGreaterThan(before);
    });

    it('total equals the estimated quota (5 MB)', () => {
      const { total } = storageManager.getUsage();
      expect(total).toBe(5 * 1024 * 1024);
    });
  });

  describe('cleanup', () => {
    it('returns a non-negative number of bytes freed', () => {
      localStorage.setItem('draft_input_session1', 'a'.repeat(100));
      const freed = storageManager.cleanup(1);
      expect(typeof freed).toBe('number');
      expect(freed).toBeGreaterThanOrEqual(0);
    });

    it('removes draft entries (low priority) before protected entries', () => {
      localStorage.setItem('draft_input_session1', 'draft');
      localStorage.setItem('auth-token', 'token');
      storageManager.cleanup(10000);
      expect(localStorage.getItem('draft_input_session1')).toBeNull();
      expect(localStorage.getItem('auth-token')).toBe('token');
    });

    it('never removes protected keys (auth-token, theme, userLanguage)', () => {
      localStorage.setItem('auth-token', 'token');
      localStorage.setItem('theme', 'dark');
      localStorage.setItem('userLanguage', 'en');
      storageManager.cleanup(10_000_000);
      expect(localStorage.getItem('auth-token')).toBe('token');
      expect(localStorage.getItem('theme')).toBe('dark');
      expect(localStorage.getItem('userLanguage')).toBe('en');
    });

    it('stops once the target free bytes have been reached', () => {
      localStorage.setItem('draft_input_a', 'a'.repeat(200));
      localStorage.setItem('draft_input_b', 'b'.repeat(200));
      // Very small target — should only need to free a little
      const freed = storageManager.cleanup(1);
      expect(freed).toBeGreaterThan(0);
    });

    it('cleans command_history entries', () => {
      localStorage.setItem('command_history_session1', 'history');
      storageManager.cleanup(10000);
      expect(localStorage.getItem('command_history_session1')).toBeNull();
    });

    it('uses timestamp metadata from stored JSON arrays', () => {
      // Entries with older timestamps should be removed first
      const oldEntry = JSON.stringify([{ timestamp: new Date('2020-01-01').toISOString() }]);
      const newEntry = JSON.stringify([{ timestamp: new Date('2024-01-01').toISOString() }]);
      localStorage.setItem('draft_input_old', oldEntry);
      localStorage.setItem('draft_input_new', newEntry);
      // Cleanup just enough to remove one
      storageManager.cleanup(1);
      expect(localStorage.getItem('draft_input_old')).toBeNull();
    });
  });

  describe('getConfig', () => {
    it('returns an object with all config fields', () => {
      const config = storageManager.getConfig();
      expect(config).toHaveProperty('MAX_USAGE_PERCENT');
      expect(config).toHaveProperty('ESTIMATED_QUOTA');
      expect(config).toHaveProperty('PROTECTED_KEYS');
      expect(config).toHaveProperty('CLEANUP_PRIORITY');
    });

    it('returns a different reference on each call (defensive copy)', () => {
      const config1 = storageManager.getConfig();
      const config2 = storageManager.getConfig();
      expect(config1).not.toBe(config2);
    });

    it('PROTECTED_KEYS includes auth-token, theme, userLanguage', () => {
      const { PROTECTED_KEYS } = storageManager.getConfig();
      expect(PROTECTED_KEYS).toContain('auth-token');
      expect(PROTECTED_KEYS).toContain('theme');
      expect(PROTECTED_KEYS).toContain('userLanguage');
    });

    it('MAX_USAGE_PERCENT is between 0 and 1', () => {
      const { MAX_USAGE_PERCENT } = storageManager.getConfig();
      expect(MAX_USAGE_PERCENT).toBeGreaterThan(0);
      expect(MAX_USAGE_PERCENT).toBeLessThanOrEqual(1);
    });
  });
});

// ---------------------------------------------------------------------------
// safeLocalStorage (legacy compatibility)
// ---------------------------------------------------------------------------

describe('safeLocalStorage (legacy compatibility)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('setItem stores a raw string', () => {
    safeLocalStorage.setItem('key', 'value');
    expect(localStorage.getItem('key')).toBe('value');
  });

  it('setItem returns true on success', () => {
    expect(safeLocalStorage.setItem('key', 'value')).toBe(true);
  });

  it('getItem returns the raw string', () => {
    localStorage.setItem('key', 'value');
    expect(safeLocalStorage.getItem('key')).toBe('value');
  });

  it('getItem returns null for a missing key', () => {
    expect(safeLocalStorage.getItem('nonexistent')).toBeNull();
  });

  it('removeItem removes the item', () => {
    localStorage.setItem('key', 'value');
    safeLocalStorage.removeItem('key');
    expect(localStorage.getItem('key')).toBeNull();
  });

  it('removeItem returns true on success', () => {
    localStorage.setItem('key', 'value');
    expect(safeLocalStorage.removeItem('key')).toBe(true);
  });
});
