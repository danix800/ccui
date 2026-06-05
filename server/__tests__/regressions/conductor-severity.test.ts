// server/__tests__/regressions/conductor-severity.test.ts

import { severityForPayloadType, batchSeverity } from '@server/services/conductor/severity';

import type { HydratedSignal } from '@server/services/conductor/types';

function mkSignal(payload_type: string): HydratedSignal {
  return {
    source_signal_id: 1,
    session_id: 's',
    project_path: '/p',
    payload_type,
    priority: 'normal',
    summary: '',
    received_at: 0,
    details: {},
  };
}

describe('regression: conductor severity routing', () => {
  it('payload.type → severity table per spec §5', () => {
    expect(severityForPayloadType('stuck_signal:idle')).toBe('normal');
    expect(severityForPayloadType('stuck_signal:retry_loop')).toBe('normal');
    expect(severityForPayloadType('stuck_signal:timed_out')).toBe('high');
    expect(severityForPayloadType('stuck_signal:error_storm')).toBe('high');
  });

  it('unknown payload type falls back to normal (defensive)', () => {
    expect(severityForPayloadType('stuck_signal:weird_future_thing')).toBe('normal');
    expect(severityForPayloadType('not_a_stuck_signal')).toBe('normal');
  });

  it('batch severity = max(high>normal>low)', () => {
    expect(batchSeverity([mkSignal('stuck_signal:idle')])).toBe('normal');
    expect(batchSeverity([mkSignal('stuck_signal:idle'), mkSignal('stuck_signal:timed_out')])).toBe(
      'high'
    );
    expect(batchSeverity([])).toBe('normal'); // empty batch defaults
  });
});
