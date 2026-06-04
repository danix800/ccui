// server/__tests__/regressions/stuck-signals-config.test.ts
//
// S4 Task 1.2 — getStuckSignalsConfig defaults / env / DB / clamp.
//
// Per-file scoping: deletes only the 6 stuck_signals.* config keys it owns.

import { knowledgeDb } from '@server/database/knowledge';
import { getStuckSignalsConfig } from '@server/services/stuck-signals/config';

const KEYS = [
  'stuck_signals.idle_minutes',
  'stuck_signals.retry_loop_k',
  'stuck_signals.retry_loop_window_minutes',
  'stuck_signals.timeout_minutes',
  'stuck_signals.error_storm_count',
  'stuck_signals.error_storm_window_minutes',
];

const ENV_KEYS = [
  'STUCK_SIGNALS_IDLE_MINUTES',
  'STUCK_SIGNALS_RETRY_LOOP_K',
  'STUCK_SIGNALS_RETRY_LOOP_WINDOW_MINUTES',
  'STUCK_SIGNALS_TIMEOUT_MINUTES',
  'STUCK_SIGNALS_ERROR_STORM_COUNT',
  'STUCK_SIGNALS_ERROR_STORM_WINDOW_MINUTES',
];

function cleanup(): void {
  knowledgeDb.deleteConfigKeys(KEYS);
  for (const k of ENV_KEYS) delete process.env[k];
}

describe('regression: getStuckSignalsConfig', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('returns spec defaults when no DB row and no env var', () => {
    const cfg = getStuckSignalsConfig();
    expect(cfg.idle_minutes).toBe(30);
    expect(cfg.retry_loop_k).toBe(3);
    expect(cfg.retry_loop_window_minutes).toBe(30);
    expect(cfg.timeout_minutes).toBe(20);
    expect(cfg.error_storm_count).toBe(5);
    expect(cfg.error_storm_window_minutes).toBe(10);
  });

  it('env var overrides default', () => {
    process.env.STUCK_SIGNALS_IDLE_MINUTES = '45';
    expect(getStuckSignalsConfig().idle_minutes).toBe(45);
  });

  it('DB row overrides env var', () => {
    process.env.STUCK_SIGNALS_IDLE_MINUTES = '45';
    knowledgeDb.setConfig('stuck_signals.idle_minutes', 60, 'human');
    expect(getStuckSignalsConfig().idle_minutes).toBe(60);
  });

  it('clamps below minBound and above maxBound', () => {
    knowledgeDb.setConfig('stuck_signals.idle_minutes', 0, 'human'); // min 1
    knowledgeDb.setConfig('stuck_signals.timeout_minutes', 9999, 'human'); // max 240
    const cfg = getStuckSignalsConfig();
    expect(cfg.idle_minutes).toBe(1);
    expect(cfg.timeout_minutes).toBe(240);
  });
});
