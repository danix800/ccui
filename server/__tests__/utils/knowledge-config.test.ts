/**
 * Unit tests for knowledge-config — configuration management with DB + env fallback.
 *
 * Both @server/database/knowledge and @server/utils/logger are mocked
 * because knowledge-config imports knowledgeDb at module level.
 */
import { jest } from '@jest/globals';

// Set up mocks before any imports
const mockGetConfig = jest.fn();
const mockSetConfig = jest.fn();
const mockGetAllConfig = jest.fn();
const mockDeleteConfigKeys = jest.fn();

jest.unstable_mockModule('@server/database/knowledge', () => ({
  knowledgeDb: {
    getConfig: mockGetConfig,
    setConfig: mockSetConfig,
    getAllConfig: mockGetAllConfig,
    deleteConfigKeys: mockDeleteConfigKeys,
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

// Dynamic imports after mocking
const {
  CONFIG_ITEMS,
  invalidateConfigCache,
  getInjectionConfig,
  getAllConfigWithDefaults,
  setConfigValue,
  resetAllConfig,
} = await import('@server/utils/knowledge-config');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clearMocks() {
  mockGetConfig.mockReset();
  mockSetConfig.mockReset();
  mockGetAllConfig.mockReset();
  mockDeleteConfigKeys.mockReset();
}

beforeEach(() => {
  clearMocks();
  invalidateConfigCache();
  // Clear env vars between tests
  delete process.env.KNOWLEDGE_CATALOG_SIZE;
  delete process.env.KNOWLEDGE_LLM_SELECTION;
  delete process.env.KNOWLEDGE_LLM_MODEL;
  delete process.env.KNOWLEDGE_LLM_TIMEOUT;
  delete process.env.KNOWLEDGE_AUTO_EXTRACT;
});

// ---------------------------------------------------------------------------
// CONFIG_ITEMS
// ---------------------------------------------------------------------------

describe('CONFIG_ITEMS', () => {
  it('is an array with 7 items', () => {
    expect(CONFIG_ITEMS).toHaveLength(7);
  });

  it('contains injection.enabled with boolean flag', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'injection.enabled');
    expect(item).toBeDefined();
    expect(item!.isBoolean).toBe(true);
    expect(item!.defaultValue).toBe(1);
  });

  it('contains injection.catalog_size with env var', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'injection.catalog_size');
    expect(item).toBeDefined();
    expect(item!.envVar).toBe('KNOWLEDGE_CATALOG_SIZE');
    expect(item!.defaultValue).toBe(10);
    expect(item!.minBound).toBe(1);
    expect(item!.maxBound).toBe(50);
  });

  it('contains injection.min_confidence with step 0.05', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'injection.min_confidence');
    expect(item).toBeDefined();
    expect(item!.step).toBeCloseTo(0.05);
    expect(item!.defaultValue).toBe(0.5);
  });

  it('contains injection.llm_model as enum type', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'injection.llm_model');
    expect(item).toBeDefined();
    expect(item!.type).toBe('enum');
    expect(item!.enumOptions).toHaveLength(2);
    expect(item!.defaultStringValue).toBe('claude-haiku-4-5-20251001');
  });

  it('contains extraction.auto_extract', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'extraction.auto_extract');
    expect(item).toBeDefined();
    expect(item!.isBoolean).toBe(true);
    expect(item!.defaultValue).toBe(0);
  });

  it('all items have required fields', () => {
    for (const item of CONFIG_ITEMS) {
      expect(item).toHaveProperty('key');
      expect(item).toHaveProperty('defaultValue');
      expect(item).toHaveProperty('minBound');
      expect(item).toHaveProperty('maxBound');
      expect(item).toHaveProperty('step');
      expect(item).toHaveProperty('isBoolean');
    }
  });
});

// ---------------------------------------------------------------------------
// getInjectionConfig — DB value takes priority
// ---------------------------------------------------------------------------

describe('getInjectionConfig', () => {
  it('returns default values when DB returns null and no env vars', () => {
    mockGetConfig.mockReturnValue(null);
    const config = getInjectionConfig();
    expect(config.enabled).toBe(true); // defaultValue=1 → true
    expect(config.catalogSize).toBe(10);
    expect(config.llmSelection).toBe(false); // defaultValue=0 → false
    expect(config.llmModel).toBe('claude-haiku-4-5-20251001');
    expect(config.llmTimeout).toBe(10);
    expect(config.minConfidence).toBeCloseTo(0.5);
    expect(config.autoExtract).toBe(false); // defaultValue=0 → false
  });

  it('uses DB value when available', () => {
    // Return specific values for each key
    mockGetConfig.mockImplementation((key) => {
      const values: Record<string, number> = {
        'injection.enabled': 1,
        'injection.catalog_size': 25,
        'injection.llm_selection': 1,
        'injection.llm_timeout': 20,
        'injection.min_confidence': 0.7,
        'extraction.auto_extract': 1,
      };
      return values[key as string] !== undefined ? { value: values[key as string] } : null;
    });

    const config = getInjectionConfig();
    expect(config.catalogSize).toBe(25);
    expect(config.llmSelection).toBe(true);
    expect(config.llmTimeout).toBe(20);
    expect(config.minConfidence).toBeCloseTo(0.7);
    expect(config.autoExtract).toBe(true);
  });

  it('falls back to env var when DB returns null', () => {
    mockGetConfig.mockReturnValue(null);
    process.env.KNOWLEDGE_CATALOG_SIZE = '30';
    invalidateConfigCache();
    const config = getInjectionConfig();
    expect(config.catalogSize).toBe(30);
  });

  it('reads boolean env var as true for "true" string', () => {
    mockGetConfig.mockReturnValue(null);
    process.env.KNOWLEDGE_LLM_SELECTION = 'true';
    invalidateConfigCache();
    const config = getInjectionConfig();
    expect(config.llmSelection).toBe(true);
  });

  it('reads boolean env var as true for "1" string', () => {
    mockGetConfig.mockReturnValue(null);
    process.env.KNOWLEDGE_AUTO_EXTRACT = '1';
    invalidateConfigCache();
    const config = getInjectionConfig();
    expect(config.autoExtract).toBe(true);
  });

  it('reads boolean env var as false for "false" string', () => {
    mockGetConfig.mockReturnValue(null);
    process.env.KNOWLEDGE_LLM_SELECTION = 'false';
    invalidateConfigCache();
    const config = getInjectionConfig();
    expect(config.llmSelection).toBe(false);
  });

  it('uses cached value on second call (does not re-query DB)', () => {
    mockGetConfig.mockReturnValue(null);
    getInjectionConfig(); // first call
    getInjectionConfig(); // second call — should use cache
    // DB was called 7 times (once per config item) for first call only
    expect(mockGetConfig).toHaveBeenCalledTimes(7);
  });

  it('re-queries DB after invalidateConfigCache()', () => {
    mockGetConfig.mockReturnValue(null);
    getInjectionConfig();
    invalidateConfigCache();
    getInjectionConfig();
    // DB queried 14 times total (7 per call)
    expect(mockGetConfig).toHaveBeenCalledTimes(14);
  });

  it('handles DB exception gracefully (falls back to defaults)', () => {
    mockGetConfig.mockImplementation(() => {
      throw new Error('DB unavailable');
    });
    // Should not throw; falls back to env/defaults
    expect(() => getInjectionConfig()).not.toThrow();
    const config = getInjectionConfig();
    expect(config.catalogSize).toBe(10); // default
  });
});

// ---------------------------------------------------------------------------
// getAllConfigWithDefaults
// ---------------------------------------------------------------------------

describe('getAllConfigWithDefaults', () => {
  it('returns an array with same length as CONFIG_ITEMS', () => {
    mockGetAllConfig.mockReturnValue([]);
    const result = getAllConfigWithDefaults();
    expect(result).toHaveLength(CONFIG_ITEMS.length);
  });

  it('returns items with required shape', () => {
    mockGetAllConfig.mockReturnValue([]);
    mockGetConfig.mockReturnValue(null);
    const result = getAllConfigWithDefaults();
    for (const item of result) {
      expect(item).toHaveProperty('key');
      expect(item).toHaveProperty('value');
      expect(item).toHaveProperty('minBound');
      expect(item).toHaveProperty('maxBound');
      expect(item).toHaveProperty('step');
      expect(item).toHaveProperty('isBoolean');
      expect(item).toHaveProperty('updatedAt');
      expect(item).toHaveProperty('updatedBy');
    }
  });

  it('uses DB row value when key is in dbConfigs', () => {
    mockGetAllConfig.mockReturnValue([
      { key: 'injection.catalog_size', value: 20, updatedAt: '2024-01-01', updatedBy: 'human' },
    ]);
    const result = getAllConfigWithDefaults();
    const catalogItem = result.find((r) => r.key === 'injection.catalog_size');
    expect(catalogItem!.value).toBe(20);
    expect(catalogItem!.updatedAt).toBe('2024-01-01');
    expect(catalogItem!.updatedBy).toBe('human');
  });

  it('uses default/env value when key is NOT in dbConfigs', () => {
    mockGetAllConfig.mockReturnValue([]);
    mockGetConfig.mockReturnValue(null);
    const result = getAllConfigWithDefaults();
    const catalogItem = result.find((r) => r.key === 'injection.catalog_size');
    expect(catalogItem!.value).toBe(10); // hardcoded default
    expect(catalogItem!.updatedAt).toBeNull();
    expect(catalogItem!.updatedBy).toBe('default');
  });

  it('handles DB getAllConfig exception gracefully', () => {
    mockGetAllConfig.mockImplementation(() => {
      throw new Error('DB error');
    });
    mockGetConfig.mockReturnValue(null);
    expect(() => getAllConfigWithDefaults()).not.toThrow();
    const result = getAllConfigWithDefaults();
    expect(result).toHaveLength(CONFIG_ITEMS.length);
  });

  it('returns enum metadata for enum config items', () => {
    mockGetAllConfig.mockReturnValue([]);
    mockGetConfig.mockReturnValue(null);
    const result = getAllConfigWithDefaults();
    const llmModel = result.find((r) => r.key === 'injection.llm_model');
    expect(llmModel).toBeDefined();
    expect(llmModel!.type).toBe('enum');
    expect(llmModel!.enumOptions).toHaveLength(2);
    expect(llmModel!.stringValue).toBe('claude-haiku-4-5-20251001');
  });

  it('uses DB string value for enum config when available', () => {
    mockGetAllConfig.mockReturnValue([
      {
        key: 'injection.llm_model',
        value: 'claude-sonnet-4-6-20250514',
        updatedAt: '2024-01-01',
        updatedBy: 'human',
      },
    ]);
    const result = getAllConfigWithDefaults();
    const llmModel = result.find((r) => r.key === 'injection.llm_model');
    expect(llmModel!.stringValue).toBe('claude-sonnet-4-6-20250514');
  });
});

// ---------------------------------------------------------------------------
// setConfigValue
// ---------------------------------------------------------------------------

describe('setConfigValue', () => {
  it('returns null (success) for a valid key and in-bounds value', () => {
    mockSetConfig.mockReturnValue(undefined);
    const result = setConfigValue('injection.catalog_size', 15);
    expect(result).toBeNull();
    expect(mockSetConfig).toHaveBeenCalledWith('injection.catalog_size', 15, 'human');
  });

  it('returns error string for unknown key', () => {
    const result = setConfigValue('nonexistent.key', 1);
    expect(typeof result).toBe('string');
    expect(result).toContain('Unknown config key');
    expect(mockSetConfig).not.toHaveBeenCalled();
  });

  it('returns error string for value below minBound', () => {
    const result = setConfigValue('injection.catalog_size', 0); // min is 1
    expect(typeof result).toBe('string');
    expect(result).toContain('out of bounds');
    expect(mockSetConfig).not.toHaveBeenCalled();
  });

  it('returns error string for value above maxBound', () => {
    const result = setConfigValue('injection.catalog_size', 100); // max is 50
    expect(typeof result).toBe('string');
    expect(result).toContain('out of bounds');
    expect(mockSetConfig).not.toHaveBeenCalled();
  });

  it('accepts value at minBound', () => {
    mockSetConfig.mockReturnValue(undefined);
    const result = setConfigValue('injection.catalog_size', 1);
    expect(result).toBeNull();
  });

  it('accepts value at maxBound', () => {
    mockSetConfig.mockReturnValue(undefined);
    const result = setConfigValue('injection.catalog_size', 50);
    expect(result).toBeNull();
  });

  it('accepts boolean 0 for boolean keys', () => {
    mockSetConfig.mockReturnValue(undefined);
    const result = setConfigValue('injection.enabled', 0);
    expect(result).toBeNull();
  });

  it('accepts boolean 1 for boolean keys', () => {
    mockSetConfig.mockReturnValue(undefined);
    const result = setConfigValue('injection.enabled', 1);
    expect(result).toBeNull();
  });

  it('accepts valid enum string for enum keys', () => {
    mockSetConfig.mockReturnValue(undefined);
    const result = setConfigValue('injection.llm_model', 'claude-sonnet-4-6-20250514');
    expect(result).toBeNull();
    expect(mockSetConfig).toHaveBeenCalledWith(
      'injection.llm_model',
      'claude-sonnet-4-6-20250514',
      'human'
    );
  });

  it('rejects invalid enum string for enum keys', () => {
    const result = setConfigValue('injection.llm_model', 'invalid-model');
    expect(typeof result).toBe('string');
    expect(result).toContain('Invalid value');
    expect(mockSetConfig).not.toHaveBeenCalled();
  });

  it('rejects number value for enum keys', () => {
    const result = setConfigValue('injection.llm_model', 42);
    expect(typeof result).toBe('string');
    expect(result).toContain('must be a string');
    expect(mockSetConfig).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// resetAllConfig
// ---------------------------------------------------------------------------

describe('resetAllConfig', () => {
  it('calls deleteConfigKeys with all config keys', () => {
    mockDeleteConfigKeys.mockReturnValue(undefined);
    resetAllConfig();
    expect(mockDeleteConfigKeys).toHaveBeenCalledTimes(1);
    const deletedKeys = mockDeleteConfigKeys.mock.calls[0][0];
    expect(deletedKeys).toHaveLength(CONFIG_ITEMS.length);
    for (const item of CONFIG_ITEMS) {
      expect(deletedKeys).toContain(item.key);
    }
  });

  it('invalidates the config cache after reset', () => {
    mockDeleteConfigKeys.mockReturnValue(undefined);
    mockGetConfig.mockReturnValue(null);

    // Fill cache first
    getInjectionConfig();
    const callCountBefore = mockGetConfig.mock.calls.length;

    // Reset should clear cache
    resetAllConfig();

    // Next call should re-query DB
    getInjectionConfig();
    expect(mockGetConfig.mock.calls.length).toBeGreaterThan(callCountBefore);
  });
});

// ---------------------------------------------------------------------------
// invalidateConfigCache
// ---------------------------------------------------------------------------

describe('invalidateConfigCache', () => {
  it('can be called without error when cache is empty', () => {
    expect(() => invalidateConfigCache()).not.toThrow();
  });

  it('forces re-read on next getInjectionConfig call', () => {
    mockGetConfig.mockReturnValue(null);
    getInjectionConfig();
    invalidateConfigCache();
    getInjectionConfig();
    // 7 keys * 2 calls = 14 total DB reads
    expect(mockGetConfig.mock.calls.length).toBe(14);
  });
});
