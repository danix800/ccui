/**
 * Regression: Unified Task Layer S2 — task extractor config (Phase 3 / Task 3.1).
 *
 * Three knobs gate the LLM extractor:
 *   - extractor.enabled              (boolean, default false)
 *   - extractor.lookback_days        (number,  default 14, hard cap 30)
 *   - extractor.max_sessions_per_tick (number, default 20, hard cap 100)
 *
 * Defaults are conservative (flag OFF, modest window/throttle). Hard caps clamp
 * at read time — even if a DB value or env var pushes past the cap, the runtime
 * silently clamps. This prevents accidental cost explosions if someone edits the
 * config table directly.
 */
import { jest } from '@jest/globals';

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

const { CONFIG_ITEMS, invalidateConfigCache, getTaskExtractorConfig, setConfigValue } =
  await import('@server/utils/knowledge-config');

function clearMocks() {
  mockGetConfig.mockReset();
  mockSetConfig.mockReset();
  mockGetAllConfig.mockReset();
  mockDeleteConfigKeys.mockReset();
}

beforeEach(() => {
  clearMocks();
  invalidateConfigCache();
  delete process.env.TASK_EXTRACTOR_ENABLED;
  delete process.env.TASK_EXTRACTOR_LOOKBACK_DAYS;
  delete process.env.TASK_EXTRACTOR_MAX_SESSIONS_PER_TICK;
});

describe('CONFIG_ITEMS — task extractor entries', () => {
  it('contains extractor.enabled as a boolean flag default 0 (OFF)', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'extractor.enabled');
    expect(item).toBeDefined();
    expect(item!.isBoolean).toBe(true);
    expect(item!.defaultValue).toBe(0);
  });

  it('contains extractor.lookback_days with default 14 and hard cap 30', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'extractor.lookback_days');
    expect(item).toBeDefined();
    expect(item!.defaultValue).toBe(14);
    expect(item!.minBound).toBe(0);
    expect(item!.maxBound).toBe(30);
    expect(item!.isBoolean).toBe(false);
  });

  it('contains extractor.max_sessions_per_tick with default 20 and hard cap 100', () => {
    const item = CONFIG_ITEMS.find((i) => i.key === 'extractor.max_sessions_per_tick');
    expect(item).toBeDefined();
    expect(item!.defaultValue).toBe(20);
    expect(item!.minBound).toBe(1);
    expect(item!.maxBound).toBe(100);
    expect(item!.isBoolean).toBe(false);
  });
});

describe('getTaskExtractorConfig — defaults and clamping', () => {
  it('returns conservative defaults when DB returns null and no env vars set', () => {
    mockGetConfig.mockReturnValue(null);
    const cfg = getTaskExtractorConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.lookback_days).toBe(14);
    expect(cfg.max_sessions_per_tick).toBe(20);
  });

  it('honors DB values within caps', () => {
    mockGetConfig.mockImplementation((key) => {
      const values: Record<string, number> = {
        'extractor.enabled': 1,
        'extractor.lookback_days': 7,
        'extractor.max_sessions_per_tick': 50,
      };
      return values[key as string] !== undefined ? { value: values[key as string] } : null;
    });
    const cfg = getTaskExtractorConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.lookback_days).toBe(7);
    expect(cfg.max_sessions_per_tick).toBe(50);
  });

  it('clamps lookback_days=60 down to 30 (hard cap)', () => {
    // setConfigValue would reject this, but a direct DB edit could land 60.
    // Read-time clamping guarantees the runtime never honors out-of-cap values.
    mockGetConfig.mockImplementation((key) =>
      key === 'extractor.lookback_days' ? { value: 60 } : null
    );
    const cfg = getTaskExtractorConfig();
    expect(cfg.lookback_days).toBe(30);
  });

  it('clamps max_sessions_per_tick=500 down to 100 (hard cap)', () => {
    mockGetConfig.mockImplementation((key) =>
      key === 'extractor.max_sessions_per_tick' ? { value: 500 } : null
    );
    const cfg = getTaskExtractorConfig();
    expect(cfg.max_sessions_per_tick).toBe(100);
  });

  it('clamps lookback_days=-3 up to 0 (lower bound)', () => {
    mockGetConfig.mockImplementation((key) =>
      key === 'extractor.lookback_days' ? { value: -3 } : null
    );
    const cfg = getTaskExtractorConfig();
    expect(cfg.lookback_days).toBe(0);
  });

  it('clamps max_sessions_per_tick=0 up to 1 (lower bound)', () => {
    mockGetConfig.mockImplementation((key) =>
      key === 'extractor.max_sessions_per_tick' ? { value: 0 } : null
    );
    const cfg = getTaskExtractorConfig();
    expect(cfg.max_sessions_per_tick).toBe(1);
  });

  it('reads enabled from env var TASK_EXTRACTOR_ENABLED=true when DB is null', () => {
    mockGetConfig.mockReturnValue(null);
    process.env.TASK_EXTRACTOR_ENABLED = 'true';
    invalidateConfigCache();
    const cfg = getTaskExtractorConfig();
    expect(cfg.enabled).toBe(true);
  });
});

describe('setConfigValue — task extractor knobs', () => {
  it('rejects extractor.lookback_days=60 (out of bounds)', () => {
    const err = setConfigValue('extractor.lookback_days', 60);
    expect(err).toContain('out of bounds');
    expect(mockSetConfig).not.toHaveBeenCalled();
  });

  it('accepts extractor.lookback_days=30 (at upper bound)', () => {
    mockSetConfig.mockReturnValue(undefined);
    const err = setConfigValue('extractor.lookback_days', 30);
    expect(err).toBeNull();
  });

  it('accepts extractor.enabled=1', () => {
    mockSetConfig.mockReturnValue(undefined);
    const err = setConfigValue('extractor.enabled', 1);
    expect(err).toBeNull();
  });
});
