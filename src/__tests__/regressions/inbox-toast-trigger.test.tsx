// src/__tests__/regressions/inbox-toast-trigger.test.tsx
//
// vc-16 — toast fires only for severity_effective ∈ {high, critical}.

import { beforeEach, describe, expect, it } from 'vitest';

import {
  __test_inspectQueue,
  __test_resetToasts,
  dispatchInboxSnapshotForToast,
  showInboxToast,
} from '@/components/inbox/inbox-toast-queue';

import type { InboxItem, InboxSeverityEffective } from '@/types/inbox';

function makeItem(sev: InboxSeverityEffective): InboxItem {
  return {
    id: Math.floor(Math.random() * 1e6),
    type: 'triage:investigate',
    recommended_action: 'investigate',
    severity_raw: 'high',
    severity_effective: sev,
    priority: 'high',
    summary: 'sum',
    rationale: 'rat',
    next_steps: [],
    target_session_id: 'app-x',
    target_session_exists: true,
    source_signal_id: 1,
    batch_size: 1,
    status: 'pending',
    handled_by: null,
    handled_at: null,
    created_at: '2026-06-05T00:00:00Z',
    created_at_ms: 0,
    is_unread: true,
  };
}

describe('regression: inbox toast trigger (vc-16)', () => {
  beforeEach(() => {
    __test_resetToasts();
  });

  it('only fires for high and critical', () => {
    const items: InboxItem[] = [
      makeItem('low'),
      makeItem('medium'),
      makeItem('high'),
      makeItem('critical'),
    ];
    // Simulate "all items are new" — pass an empty prev set.
    dispatchInboxSnapshotForToast(new Set<number>(), items, /* onInboxPage */ false);
    const queued = __test_inspectQueue();
    expect(queued).toHaveLength(2);
    expect(queued.map((i) => i.severity_effective).sort()).toEqual(['critical', 'high']);
  });

  it('suppresses entirely when onInboxPage is true', () => {
    const items: InboxItem[] = [makeItem('high'), makeItem('critical')];
    dispatchInboxSnapshotForToast(new Set<number>(), items, /* onInboxPage */ true);
    expect(__test_inspectQueue()).toHaveLength(0);
  });

  it('does not re-fire for ids already present in prev', () => {
    const a = makeItem('high');
    a.id = 100;
    const b = makeItem('critical');
    b.id = 200;
    dispatchInboxSnapshotForToast(new Set<number>([100]), [a, b], false);
    const queued = __test_inspectQueue();
    expect(queued).toHaveLength(1);
    expect(queued[0]?.id).toBe(200);
  });

  it('caps queue at 3 visible toasts', () => {
    for (let i = 0; i < 5; i++) showInboxToast(makeItem('critical'));
    expect(__test_inspectQueue().length).toBeLessThanOrEqual(3);
  });
});
