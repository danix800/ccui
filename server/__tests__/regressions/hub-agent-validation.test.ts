// server/__tests__/regressions/hub-agent-validation.test.ts
//
// S5b Task 2.3 — validateAgentOutput enforces the 5 rules in §8.4:
//   1. every task_ref ∈ allowed set
//   2. bucket ∈ {hot,warm,cool}
//   3. rank_in_bucket per bucket is 0-based + unique
//   4. notes is non-empty string
//   5. hot bucket entries require rationale; warm optional; cool ignored

import { validateAgentOutput } from '@server/services/hub-agent/agent';

const allowed = new Set(['pge:feature_items:a', 'session:session_tasks:b', 'scheduled:job_runs:c']);

describe('regression: hub agent output validation', () => {
  it('accepts a valid minimum output', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [{ task_ref: 'pge:feature_items:a', rank_in_bucket: 0, rationale: 'urgent' }],
          warm: [],
          cool: [],
        },
        signals_summary: [],
        notes: 'cold start',
      },
      allowed
    );
    expect(result.ok).toBe(true);
  });

  it('rejects unknown task_ref (confabulation guard)', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [],
          warm: [{ task_ref: 'pge:feature_items:zzz', rank_in_bucket: 0 }],
          cool: [],
        },
        signals_summary: [],
        notes: 'ok',
      },
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/unknown task_ref/);
  });

  it('rejects empty notes', () => {
    const result = validateAgentOutput(
      {
        buckets: { hot: [], warm: [], cool: [] },
        signals_summary: [],
        notes: '   ',
      },
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/notes/);
  });

  it('rejects missing notes', () => {
    const result = validateAgentOutput(
      {
        buckets: { hot: [], warm: [], cool: [] },
        signals_summary: [],
      } as never,
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/notes/);
  });

  it('rejects hot entry without rationale', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [{ task_ref: 'pge:feature_items:a', rank_in_bucket: 0 }],
          warm: [],
          cool: [],
        },
        signals_summary: [],
        notes: 'x',
      },
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/rationale/);
  });

  it('rejects duplicate rank_in_bucket within a bucket', () => {
    const result = validateAgentOutput(
      {
        buckets: {
          hot: [
            { task_ref: 'pge:feature_items:a', rank_in_bucket: 0, rationale: 'r1' },
            { task_ref: 'session:session_tasks:b', rank_in_bucket: 0, rationale: 'r2' },
          ],
          warm: [],
          cool: [],
        },
        signals_summary: [],
        notes: 'x',
      },
      allowed
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/rank_in_bucket/);
  });

  it('rejects invalid bucket name', () => {
    const out = {
      buckets: { hot: [], warm: [], cool: [], lukewarm: [] },
      signals_summary: [],
      notes: 'x',
    };
    const result = validateAgentOutput(out as never, allowed);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/bucket/);
  });
});
