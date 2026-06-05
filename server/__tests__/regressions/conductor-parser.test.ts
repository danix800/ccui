// server/__tests__/regressions/conductor-parser.test.ts
//
// S5 Task 2.3 — strict JSON validation of triage SDK output (§10).

import { parseTriagePayload } from '@server/services/conductor/parser';

const ECHO = { target_session_id: 'sess-1', source_signal_id: 42 };

function valid(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    severity: 'normal',
    recommended_action: 'investigate',
    target_session_id: 'sess-1',
    source_signal_id: 42,
    rationale: 'rationale text',
    next_steps: [{ step: 'do X', owner: 'agent', urgency: 'soon' }],
    ...overrides,
  });
}

describe('regression: conductor parser', () => {
  it('accepts a well-formed payload', () => {
    const p = parseTriagePayload(valid(), ECHO);
    expect(p).not.toBeNull();
    expect(p!.severity).toBe('normal');
    expect(p!.recommended_action).toBe('investigate');
  });

  it('strips a ```json fence', () => {
    const fenced = '```json\n' + valid() + '\n```';
    expect(parseTriagePayload(fenced, ECHO)).not.toBeNull();
  });

  it('strips a plain ``` fence', () => {
    const fenced = '```\n' + valid() + '\n```';
    expect(parseTriagePayload(fenced, ECHO)).not.toBeNull();
  });

  it('rejects malformed JSON', () => {
    expect(parseTriagePayload('not json', ECHO)).toBeNull();
  });

  it('rejects invalid severity enum', () => {
    expect(parseTriagePayload(valid({ severity: 'critical' }), ECHO)).toBeNull();
  });

  it('rejects invalid recommended_action enum', () => {
    expect(parseTriagePayload(valid({ recommended_action: 'nuke_it' }), ECHO)).toBeNull();
  });

  it('rejects confabulated target_session_id', () => {
    expect(parseTriagePayload(valid({ target_session_id: 'other-session' }), ECHO)).toBeNull();
  });

  it('rejects confabulated source_signal_id', () => {
    expect(parseTriagePayload(valid({ source_signal_id: 999 }), ECHO)).toBeNull();
  });

  it('rejects empty next_steps', () => {
    expect(parseTriagePayload(valid({ next_steps: [] }), ECHO)).toBeNull();
  });

  it('rejects malformed next_steps entry (bad owner)', () => {
    expect(
      parseTriagePayload(
        valid({ next_steps: [{ step: 'x', owner: 'martian', urgency: 'soon' }] }),
        ECHO
      )
    ).toBeNull();
  });
});
