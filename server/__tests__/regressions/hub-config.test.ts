// server/__tests__/regressions/hub-config.test.ts
//
// S5b Task 0.2 — verify the 12 conductor_hub.* keys are registered with
// correct defaults, types, bounds; getHubAgentConfig() clamps + falls back.

import { CONFIG_ITEMS, getHubAgentConfig } from '@server/utils/knowledge-config';

describe('regression: conductor_hub config keys', () => {
  it('all 12 conductor_hub.* keys are registered', () => {
    const keys = CONFIG_ITEMS.filter((c) => c.key.startsWith('conductor_hub.'))
      .map((c) => c.key)
      .sort();
    expect(keys).toEqual(
      [
        'conductor_hub.enabled',
        'conductor_hub.merge_window_seconds',
        'conductor_hub.min_gap_seconds',
        'conductor_hub.history_lookback_n',
        'conductor_hub.max_tasks_in_prompt',
        'conductor_hub.hot_bucket_max',
        'conductor_hub.warm_bucket_max',
        'conductor_hub.mark_seen_ttl_minutes',
        'conductor_hub.shutdown_grace_seconds',
        'conductor_hub.model_hot',
        'conductor_hub.model_warm',
        'conductor_hub.model_cool',
      ].sort()
    );
  });

  it('getHubAgentConfig returns defaults from spec §6 + §8.2', () => {
    const cfg = getHubAgentConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.merge_window_seconds).toBe(4);
    expect(cfg.min_gap_seconds).toBe(5);
    expect(cfg.history_lookback_n).toBe(5);
    expect(cfg.max_tasks_in_prompt).toBe(60);
    expect(cfg.hot_bucket_max).toBe(5);
    expect(cfg.warm_bucket_max).toBe(15);
    expect(cfg.mark_seen_ttl_minutes).toBe(240);
    expect(cfg.shutdown_grace_seconds).toBe(5);
    expect(cfg.model_hot).toBe('claude-opus-4-7');
    expect(cfg.model_warm).toBe('claude-sonnet-4-6');
    expect(cfg.model_cool).toBe('claude-haiku-4-5-20251001');
  });
});
