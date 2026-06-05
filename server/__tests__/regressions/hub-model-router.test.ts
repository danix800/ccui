// server/__tests__/regressions/hub-model-router.test.ts
//
// S5b Task 2.1 — model routing per §8.2:
//   empty batch        → cool model (cold start uses cheap model)
//   any high-severity  → hot model
//   any warm-severity  → warm model
//   else (cool only)   → cool model

import { isHighSeverity, isWarmSeverity, pickModel } from '@server/services/hub-agent/model-router';

import type { EventRow } from '@server/services/event-bus';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const cfg: HubAgentConfig = {
  enabled: true,
  merge_window_seconds: 4,
  min_gap_seconds: 5,
  history_lookback_n: 5,
  max_tasks_in_prompt: 60,
  hot_bucket_max: 5,
  warm_bucket_max: 15,
  mark_seen_ttl_minutes: 240,
  shutdown_grace_seconds: 5,
  model_hot: 'claude-opus-4-7',
  model_warm: 'claude-sonnet-4-6',
  model_cool: 'claude-haiku-4-5-20251001',
};

function evt(type: string, payload: Record<string, unknown> = {}): EventRow {
  return {
    id: 1,
    source: 'messages',
    event_type: 'message_created',
    session_id: 's1',
    project_path: '/p',
    source_pk: '1',
    payload: { type, ...payload },
    created_at: Date.now(),
  };
}

describe('regression: hub model-router', () => {
  it('empty batch → cool model', () => {
    expect(pickModel([], cfg)).toBe('claude-haiku-4-5-20251001');
  });

  it('triage:abort_session → hot', () => {
    expect(pickModel([evt('triage:abort_session')], cfg)).toBe('claude-opus-4-7');
  });

  it('stuck_signal:timed_out → hot', () => {
    expect(pickModel([evt('stuck_signal:timed_out')], cfg)).toBe('claude-opus-4-7');
  });

  it('stuck_signal:error_storm → hot', () => {
    expect(pickModel([evt('stuck_signal:error_storm')], cfg)).toBe('claude-opus-4-7');
  });

  it('triage:investigate (no high) → warm', () => {
    expect(pickModel([evt('triage:investigate')], cfg)).toBe('claude-sonnet-4-6');
  });

  it('stuck_signal:idle alone → warm', () => {
    expect(pickModel([evt('stuck_signal:idle')], cfg)).toBe('claude-sonnet-4-6');
  });

  it('mixed: hot wins over warm', () => {
    expect(pickModel([evt('stuck_signal:idle'), evt('triage:abort_session')], cfg)).toBe(
      'claude-opus-4-7'
    );
  });

  it('unrelated event_type → cool', () => {
    expect(pickModel([evt('task_status_changed')], cfg)).toBe('claude-haiku-4-5-20251001');
  });

  it('isHighSeverity flags triage:abort_session', () => {
    expect(isHighSeverity(evt('triage:abort_session'))).toBe(true);
    expect(isHighSeverity(evt('triage:investigate'))).toBe(false);
  });

  it('isWarmSeverity flags stuck_signal:idle + triage:investigate', () => {
    expect(isWarmSeverity(evt('stuck_signal:idle'))).toBe(true);
    expect(isWarmSeverity(evt('triage:investigate'))).toBe(true);
    expect(isWarmSeverity(evt('task_status_changed'))).toBe(false);
  });
});
