// server/__tests__/regressions/hub-task-ref-string.test.ts
//
// S5b Task 0.1 — `taskRefString` is the single source of truth for the
// `<origin>:<raw_ref.table>:<raw_ref.pk>` encoding consumed by Hub Agent
// and (later) S6. Hub MUST NOT recompute this format anywhere.

import { taskRefString } from '@server/services/unified-task-service';

import type { UnifiedTask } from '@server/services/unified-task-service';

describe('regression: taskRefString', () => {
  const base: UnifiedTask = {
    origin: 'pge',
    id: 'fi-1',
    session_id: null,
    project_path: '/p',
    content: 'x',
    status: 'pending',
    source_table: 'feature_items',
    created_at: 0,
    updated_at: 0,
    raw_ref: { table: 'feature_items', pk: 'fi-1' },
  };

  it('encodes pge feature_item', () => {
    expect(taskRefString(base)).toBe('pge:feature_items:fi-1');
  });

  it('encodes session task', () => {
    expect(
      taskRefString({
        ...base,
        origin: 'session',
        raw_ref: { table: 'session_tasks', pk: 'st-7' },
      })
    ).toBe('session:session_tasks:st-7');
  });

  it('encodes scheduled job_run', () => {
    expect(
      taskRefString({
        ...base,
        origin: 'scheduled',
        raw_ref: { table: 'job_runs', pk: 'jr-42' },
      })
    ).toBe('scheduled:job_runs:jr-42');
  });

  it('throws on missing raw_ref fields (programmer error guard)', () => {
    const bad = { ...base, raw_ref: { table: '' as never, pk: '' } };
    expect(() => taskRefString(bad)).toThrow(/taskRefString/);
  });
});
