// src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx
//
// followup-d2 finding (e) — WS reconnect / fresh-mount race.
//
// vc-28 observed that the first high-severity item emitted right after a
// page navigation (item 68) did NOT fire a toast: the fresh `prevIdsRef`
// was empty, the initial WS snapshot already contained item 68, and the
// dispatcher's "diff" ran against an empty set in a state where the user
// had in fact already seen it (race window where prior state was lost
// during the WS reconnect). The complementary noisy-reload bug is the
// same shape: every full page reload would re-fire toasts for every
// high-severity unread item because in-memory `prevIdsRef` is gone.
//
// Fix: persist "toast-seen IDs" to `sessionStorage` so the diff is
// resilient to component remounts, WS reconnects, and page reloads
// within the same tab.
//
// RED first (per AGENT.md): the assertions below describe the post-fix
// behavior. Run on pre-fix code and `should not re-toast already-seen
// items after a fresh mount` fails because the hydration helper does
// not exist yet.

import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { __test_inspectQueue, __test_resetToasts } from '@/components/inbox/inbox-toast-queue';
import InboxSidebarEntry from '@/components/inbox/InboxSidebarEntry';
import {
  __test_clearSeenIds,
  loadSeenIds,
  persistSeenIds,
  SEEN_IDS_STORAGE_KEY,
} from '@/utils/inbox-toast-seen';

import type { InboxItem, InboxSnapshotFrame, InboxWsFrame } from '@/types/inbox';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue({ ok: true }),
}));

let capturedListener: ((frame: InboxWsFrame) => void) | null = null;
vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: vi.fn((listener: (frame: InboxWsFrame) => void) => {
    capturedListener = listener;
    return { unsubscribe: vi.fn() };
  }),
}));

function makeItem(id: number, severity: InboxItem['severity_effective']): InboxItem {
  return {
    id,
    type: 'triage:investigate',
    recommended_action: 'investigate',
    severity_raw: 'high',
    severity_effective: severity,
    priority: 'high',
    summary: `item ${id}`,
    rationale: 'rat',
    next_steps: [],
    target_session_id: 'app-x',
    target_session_exists: true,
    source_signal_id: id,
    batch_size: 1,
    status: 'pending',
    handled_by: null,
    handled_at: null,
    created_at: '2026-06-07T00:00:00Z',
    created_at_ms: Date.parse('2026-06-07T00:00:00Z'),
    is_unread: true,
  };
}

function makeSnapshotFrame(items: InboxItem[]): InboxSnapshotFrame {
  return {
    type: 'inbox.snapshot',
    snapshot: {
      version: 1,
      fetched_at: Date.now(),
      unread_count: items.filter((i) => i.is_unread).length,
      items,
    },
  };
}

describe('regression: inbox toast seen-id hydration (finding e)', () => {
  beforeEach(() => {
    capturedListener = null;
    __test_resetToasts();
    __test_clearSeenIds();
  });
  afterEach(() => {
    __test_clearSeenIds();
  });

  it('helper round-trip: persist then load returns the same set', () => {
    persistSeenIds(new Set([1, 2, 100]));
    const loaded = loadSeenIds();
    expect(loaded.has(1)).toBe(true);
    expect(loaded.has(2)).toBe(true);
    expect(loaded.has(100)).toBe(true);
    expect(loaded.has(3)).toBe(false);
  });

  it('helper caps stored ids and keeps highest (newest) on overflow', () => {
    const big = new Set<number>();
    for (let i = 1; i <= 600; i++) big.add(i);
    persistSeenIds(big);
    const loaded = loadSeenIds();
    // Max 500 retained; lowest (oldest IDs) evicted first.
    expect(loaded.size).toBeLessThanOrEqual(500);
    expect(loaded.has(600)).toBe(true);
    expect(loaded.has(101)).toBe(true);
    expect(loaded.has(100)).toBe(false);
    expect(loaded.has(1)).toBe(false);
  });

  it('does NOT re-toast items already in sessionStorage seen-ids (noisy-reload bug)', () => {
    // Pre-condition: user already saw items 67 and 68 in a prior session.
    persistSeenIds(new Set([67, 68]));

    render(
      <MemoryRouter>
        <InboxSidebarEntry />
      </MemoryRouter>
    );

    // Wait for useEffect to run and capture listener.
    expect(capturedListener).not.toBeNull();
    // Simulate the WS singleton replaying the initial snapshot — both
    // items 67 and 68 are present and high-severity. They MUST NOT toast
    // because sessionStorage says the user already saw them.
    capturedListener?.(makeSnapshotFrame([makeItem(67, 'high'), makeItem(68, 'high')]));

    expect(__test_inspectQueue()).toHaveLength(0);
  });

  it('toasts genuinely new items even when older items in the same frame were already seen', () => {
    // Pre-condition: user has seen 67 (not 68).
    persistSeenIds(new Set([67]));

    render(
      <MemoryRouter>
        <InboxSidebarEntry />
      </MemoryRouter>
    );

    expect(capturedListener).not.toBeNull();
    // Frame includes both — 68 is "new to user" even though it landed in
    // the first frame after mount; this is exactly the vc-28 race shape.
    capturedListener?.(makeSnapshotFrame([makeItem(67, 'high'), makeItem(68, 'high')]));

    const queued = __test_inspectQueue();
    expect(queued).toHaveLength(1);
    expect(queued[0]?.id).toBe(68);
  });

  it('persists newly-toasted ids back to sessionStorage so a second mount stays quiet', () => {
    // Fresh tab — no prior seen IDs.
    render(
      <MemoryRouter>
        <InboxSidebarEntry />
      </MemoryRouter>
    );
    capturedListener?.(makeSnapshotFrame([makeItem(70, 'high')]));
    // Toast fires once.
    expect(__test_inspectQueue()).toHaveLength(1);

    // Now sessionStorage should remember 70.
    const stored = loadSeenIds();
    expect(stored.has(70)).toBe(true);

    // Simulate a second mount with the same singleton replay.
    __test_resetToasts();
    capturedListener = null;
    render(
      <MemoryRouter>
        <InboxSidebarEntry />
      </MemoryRouter>
    );
    const second = capturedListener as ((frame: InboxWsFrame) => void) | null;
    second?.(makeSnapshotFrame([makeItem(70, 'high')]));
    expect(__test_inspectQueue()).toHaveLength(0);
  });

  it('storage key is stable and JSON-encoded (forward compatibility check)', () => {
    persistSeenIds(new Set([1, 2, 3]));
    const raw = window.sessionStorage.getItem(SEEN_IDS_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw ?? 'null');
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toEqual(expect.arrayContaining([1, 2, 3]));
  });
});
