// server/__tests__/regressions/conductor-config.test.ts
//
// S5 Task 1.2 — verify the 8 conductor.* keys are registered with correct
// defaults, types, bounds, and that getConductorConfig() clamps + falls
// back as designed.

import { knowledgeDb } from '@server/database/knowledge';
import { getConductorConfig, CONFIG_ITEMS } from '@server/utils/knowledge-config';

const KEYS = [
  'conductor.enabled',
  'conductor.debounce_seconds',
  'conductor.dedup_window_seconds',
  'conductor.model_high',
  'conductor.model_normal',
  'conductor.max_context_events',
  'conductor.max_context_chat_messages',
  'conductor.shutdown_grace_seconds',
];

function cleanup(): void {
  knowledgeDb.deleteConfigKeys(KEYS);
}

describe('regression: conductor config keys', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('all 8 conductor.* keys are registered', () => {
    const keys = CONFIG_ITEMS.filter((c) => c.key.startsWith('conductor.'))
      .map((c) => c.key)
      .sort();
    expect(keys).toEqual(
      [
        'conductor.debounce_seconds',
        'conductor.dedup_window_seconds',
        'conductor.enabled',
        'conductor.max_context_chat_messages',
        'conductor.max_context_events',
        'conductor.model_high',
        'conductor.model_normal',
        'conductor.shutdown_grace_seconds',
      ].sort()
    );
  });

  it('getConductorConfig returns defaults from spec §4', () => {
    const cfg = getConductorConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.debounce_seconds).toBe(10);
    expect(cfg.dedup_window_seconds).toBe(300);
    expect(cfg.model_high).toBe('claude-opus-4-7');
    expect(cfg.model_normal).toBe('claude-sonnet-4-6');
    expect(cfg.max_context_events).toBe(30);
    expect(cfg.max_context_chat_messages).toBe(20);
    expect(cfg.shutdown_grace_seconds).toBe(5);
  });

  it('clamps numeric DB values that exceed hard bounds', () => {
    // debounce_seconds bound 1..120; dedup_window_seconds 30..3600
    knowledgeDb.setConfig('conductor.debounce_seconds', 9999, 'human');
    knowledgeDb.setConfig('conductor.dedup_window_seconds', 0, 'human');
    const cfg = getConductorConfig();
    expect(cfg.debounce_seconds).toBe(120);
    expect(cfg.dedup_window_seconds).toBe(30);
  });
});
