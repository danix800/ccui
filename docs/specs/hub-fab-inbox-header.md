# Hub FAB + Inbox Header Implementation Plan

> **For agentic workers:** Execute task-by-task using the PGE workflow (Planner → Generator → Evaluator). Steps use checkbox (`- [ ]`) syntax for tracking. Each task ends with a commit; pre-commit hook runs `npm run check` + related tests.

**Goal:** Move the Hub and Inbox entries off the left sidebar onto the existing FAB / header conventions — Hub becomes a FAB sub-button toggling a `<FloatingHub />` window; Inbox becomes a header-bar icon + badge that opens the existing `InboxPopover`.

**Architecture:**

- Hub: new FAB sub-button (sibling of Outline/Notebook/Memory/Tasks in `ChatInterface.tsx`) gated on `useHubEnabled()`. Click toggles `showHub` (persisted to localStorage) and renders `<FloatingHub />` — a new `Floating*` window following the canonical `FloatingNotebook` pattern (useDraggable + useResizable + bringToFront + Min/Max/X title bar). FloatingHub wraps a reusable `<HubBoard />` component extracted from `src/pages/Hub.tsx`.
- Inbox: new `<InboxHeaderEntry />` (icon + unread badge + click-to-open `InboxPopover`) mounted into a new `inboxSlot` prop on `TabNavigation.tsx`. The slot is filled from `MainContent.tsx`. Snapshot logic lives in a new `useInboxSnapshot()` hook so both the future header entry and the existing snapshot-race regression test bind to one source of truth.
- `<HubSidebarEntry />` and `<InboxSidebarEntry />` mounts are removed from `Sidebar.tsx`; both component files are deleted (verified no other consumers remain after F9 test ports).
- `/hub` and `/inbox` routes in `App.tsx` are **kept** (deep-link / new-tab targets — they live OUTSIDE the AppContent layout so they never co-mount with `<FloatingHub />`, avoiding double-WS).

**Tech Stack:** React 18 + TypeScript, Vitest + React Testing Library, lucide-react icons, react-router-dom, Tailwind. Logger: `@/utils/logger`. WS singletons: `getOrCreateInboxConnection` (already singleton-with-refcount), `connectHubWs` (single-connection-per-caller; OK because FloatingHub and `/hub` page are mutually exclusive in routing).

**Out of scope:**

- Do NOT change `conductor.enabled` / `conductor_hub.enabled` flag values or backend gating semantics.
- Do NOT modify `hubSidebarConfigCache.ts` (the 5s reload latency is parent-deferred).
- Do NOT touch backend files.

---

## File Structure

**New files:**

- `src/hooks/useHubEnabled.ts` — thin hook wrapping `fetchConductorHubEnabled`. Reusable from FAB button.
- `src/hooks/useInboxSnapshot.ts` — hook owning ws subscription + sessionStorage seen-id hydration + toast diffing (the existing InboxSidebarEntry effect, extracted verbatim).
- `src/components/hub/HubBoard.tsx` — pure board content extracted from `src/pages/Hub.tsx` (REST first-paint + WS subscription + sendSignal + bucket rendering). `<HubBoard />` takes no required props; it self-fetches.
- `src/components/FloatingHub.tsx` — Floating window wrapping `<HubBoard />`. Follows `FloatingNotebook` conventions exactly. Title bar has an "Open in new tab" link → `/hub`.
- `src/components/inbox/InboxHeaderEntry.tsx` — header-bar icon + badge + popover + mark-seen POST. Consumes `useInboxSnapshot()`.
- `src/__tests__/regressions/hub-FabEntry.test.tsx` — renamed/repurposed gating test (Hub FAB button hidden when flag = 0).
- `src/__tests__/regressions/FloatingHub.test.tsx` — min/max/close + Open-in-new-tab link asserts.
- `src/__tests__/regressions/InboxHeaderEntry.test.tsx` — badge updates + popover open + mark-seen POST.

**Modified files:**

- `src/pages/Hub.tsx` — page becomes `<main><HubBoard /></main>` (or similar pass-through). Removes inline REST/WS — those move into `HubBoard.tsx`.
- `src/components/hub/HubSidebarEntry.tsx` — **deleted** (rewritten as `useHubEnabled` first; entry file removed in F8).
- `src/components/inbox/InboxSidebarEntry.tsx` — **deleted** in F8 after the snapshot regression test is repointed to the new entry.
- `src/components/Sidebar.tsx` — remove the two imports + JSX mounts at L4-5, L304, L307.
- `src/components/MainContent.tsx` L189-203 — pass `<InboxHeaderEntry />` into `<TabNavigation inboxSlot={...} />`.
- `src/components/TabNavigation.tsx` — add optional `inboxSlot?: ReactNode` prop, render it at the right edge of the header bar (before the desktop tab group; visible on all viewport widths).
- `src/features/chat/components/ChatInterface.tsx` — add `showHub` state + persistence, add Hub sub-button to the FAB sub-button stack, render `<FloatingHub visible={showHub} onClose={...} />`.
- `src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx` — swap `<InboxSidebarEntry />` for `<InboxHeaderEntry />` (4 occurrences). Verifies the snapshot race fix still holds under the new mount point.
- `src/__tests__/components/sidebar/Sidebar.test.tsx` L160-162 — drop the now-unused `vi.mock('@/components/inbox/InboxSidebarEntry', ...)` block.
- `src/__tests__/regressions/hub-SidebarEntry.test.tsx` — **deleted** (replaced by `hub-FabEntry.test.tsx` in F9).

---

## Task Decomposition Strategy

**Generator split (per parent's guidance: single Generator + many tasks causes context drift):**

- **G1 — extractions (pure refactors, no behavior change):**
  - F1: `useHubEnabled()` hook
  - F2: `useInboxSnapshot()` hook
  - F3: `<HubBoard />` extraction from `Hub.tsx`

- **G2 — new UI + wiring + cleanup + tests:**
  - F4: `<FloatingHub />` component
  - F5: Hub FAB sub-button in `ChatInterface.tsx`
  - F6: `inboxSlot` prop on `TabNavigation.tsx` + wiring in `MainContent.tsx`
  - F7: `<InboxHeaderEntry />` component
  - F8: Remove sidebar mounts + delete entry component files
  - F9: Test ports + new regression tests

**Dependencies:**

- F3 → F4 (FloatingHub wraps HubBoard)
- F1 → F5 (FAB button gates on useHubEnabled)
- F2 → F7 (header entry consumes useInboxSnapshot)
- F4 → F5 (FAB renders FloatingHub)
- F6 → F7 (slot must exist before header entry mounts there)
- F4, F5, F7 → F8 (sidebar entries can only be removed after replacement mounts work)
- F8 → F9 (final test ports run last)

---

## Task 1 — `useHubEnabled()` hook (F1, G1)

**Files:**

- Create: `src/hooks/useHubEnabled.ts`
- Test: `src/__tests__/hooks/useHubEnabled.test.tsx`

**Goal:** Reusable hook returning `boolean | null` (null = not yet loaded). Wraps existing `fetchConductorHubEnabled` from `hubSidebarConfigCache.ts` — do NOT duplicate the cache, just consume it.

- [ ] **Step 1: Write the failing test**

`src/__tests__/hooks/useHubEnabled.test.tsx`:

```tsx
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { resetHubSidebarConfigCache } from '@/components/hub/hubSidebarConfigCache';
import { useHubEnabled } from '@/hooks/useHubEnabled';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

beforeEach(() => {
  fetchMock.mockReset();
  resetHubSidebarConfigCache();
});

describe('useHubEnabled', () => {
  it('returns null before the config arrives', () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useHubEnabled());
    expect(result.current).toBeNull();
  });

  it('returns true when conductor_hub.enabled = 1', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 1 }] }),
    });
    const { result } = renderHook(() => useHubEnabled());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('returns false when conductor_hub.enabled = 0', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 0 }] }),
    });
    const { result } = renderHook(() => useHubEnabled());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('returns false on fetch failure', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const { result } = renderHook(() => useHubEnabled());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('does not double-fetch across two consumers (cache hit)', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 1 }] }),
    });
    const a = renderHook(() => useHubEnabled());
    const b = renderHook(() => useHubEnabled());
    await waitFor(() => expect(a.result.current).toBe(true));
    await waitFor(() => expect(b.result.current).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```
npx vitest run src/__tests__/hooks/useHubEnabled.test.tsx
```

Expected: FAIL with "Cannot find module '@/hooks/useHubEnabled'".

- [ ] **Step 3: Implement the hook**

`src/hooks/useHubEnabled.ts`:

```ts
// src/hooks/useHubEnabled.ts
//
// Reusable boolean-or-null hook over the `conductor_hub.enabled` config.
// Backed by the existing module-level cache in hubSidebarConfigCache.ts,
// so multiple consumers (sidebar entry, FAB button) share a single fetch.

import { useEffect, useState } from 'react';

import { fetchConductorHubEnabled } from '@/components/hub/hubSidebarConfigCache';

/**
 * Returns:
 *   - `null` while the initial config fetch is in flight
 *   - `true`  when `conductor_hub.enabled === 1`
 *   - `false` otherwise (including fetch failure)
 */
export function useHubEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchConductorHubEnabled().then((v) => {
      if (!cancelled) setEnabled(v);
    });
    return (): void => {
      cancelled = true;
    };
  }, []);
  return enabled;
}
```

- [ ] **Step 4: Run test to verify it passes**

```
npx vitest run src/__tests__/hooks/useHubEnabled.test.tsx
```

Expected: PASS (5 tests).

- [ ] **Step 5: Verify check passes**

```
npm run check
```

Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useHubEnabled.ts src/__tests__/hooks/useHubEnabled.test.tsx
git commit -m "feat(hub): extract useHubEnabled() hook [F1]"
```

---

## Task 2 — `useInboxSnapshot()` hook (F2, G1)

**Files:**

- Create: `src/hooks/useInboxSnapshot.ts`
- Test: `src/__tests__/hooks/useInboxSnapshot.test.tsx`

**Goal:** Extract the inbox WS subscription + merge + seen-id hydration logic from `InboxSidebarEntry.tsx:31-60` into a reusable hook. Both the existing sidebar entry (until removed in F8) and the new `<InboxHeaderEntry />` (F7) consume it.

Return value: `{ snapshot, items, unreadCount }`. The hook owns the prevIdsRef + sessionStorage hydration + toast dispatch (`dispatchInboxSnapshotForToast`) so behavior is byte-identical to the current sidebar implementation.

- [ ] **Step 1: Write the failing test**

`src/__tests__/hooks/useInboxSnapshot.test.tsx`:

```tsx
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { useInboxSnapshot } from '@/hooks/useInboxSnapshot';

let captured: ((frame: unknown) => void) | null = null;
const unsubscribeMock = vi.fn();

vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: (cb: (f: unknown) => void) => {
    captured = cb;
    return { unsubscribe: unsubscribeMock };
  },
}));

vi.mock('@/components/inbox/inbox-toast-queue', () => ({
  dispatchInboxSnapshotForToast: vi.fn(),
}));

vi.mock('@/utils/inbox-toast-seen', () => ({
  loadSeenIds: () => new Set<number>(),
  recordSeenIds: vi.fn(),
}));

beforeEach(() => {
  captured = null;
  unsubscribeMock.mockReset();
});

describe('useInboxSnapshot', () => {
  it('starts with null snapshot, items=[], unreadCount=0', () => {
    const { result } = renderHook(() => useInboxSnapshot());
    expect(result.current.snapshot).toBeNull();
    expect(result.current.items).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
  });

  it('updates state when a snapshot frame arrives', () => {
    const { result } = renderHook(() => useInboxSnapshot());
    act(() => {
      captured?.({
        type: 'inbox.snapshot',
        snapshot: { version: 1, unread_count: 3, items: [{ id: 1 }, { id: 2 }] },
      });
    });
    expect(result.current.unreadCount).toBe(3);
    expect(result.current.items.map((i) => i.id)).toEqual([1, 2]);
  });

  it('updates only the unread_count when an inbox.unread frame arrives', () => {
    const { result } = renderHook(() => useInboxSnapshot());
    act(() => {
      captured?.({
        type: 'inbox.snapshot',
        snapshot: { version: 1, unread_count: 1, items: [{ id: 9 }] },
      });
    });
    act(() => {
      captured?.({ type: 'inbox.unread', unread_count: 7 });
    });
    expect(result.current.unreadCount).toBe(7);
    expect(result.current.items.map((i) => i.id)).toEqual([9]);
  });

  it('calls unsubscribe on unmount', () => {
    const { unmount } = renderHook(() => useInboxSnapshot());
    unmount();
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```
npx vitest run src/__tests__/hooks/useInboxSnapshot.test.tsx
```

Expected: FAIL with "Cannot find module '@/hooks/useInboxSnapshot'".

- [ ] **Step 3: Implement the hook**

`src/hooks/useInboxSnapshot.ts`:

```ts
// src/hooks/useInboxSnapshot.ts
//
// Shared inbox state for any component that needs the live snapshot
// (header icon, sidebar entry, etc.). Owns the WS subscription, the
// inbox.unread fast-path, sessionStorage seen-id hydration, and the
// toast-queue dispatch.
//
// Lifted verbatim from src/components/inbox/InboxSidebarEntry.tsx so
// the snapshot race fix (finding (e), vc-28) survives the relocation.

import { useEffect, useRef, useState } from 'react';

import { dispatchInboxSnapshotForToast } from '@/components/inbox/inbox-toast-queue';
import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';
import { loadSeenIds, recordSeenIds } from '@/utils/inbox-toast-seen';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';

import type { InboxItem, InboxSnapshot } from '@/types/inbox';

export interface UseInboxSnapshotResult {
  snapshot: InboxSnapshot | null;
  items: InboxItem[];
  unreadCount: number;
}

export function useInboxSnapshot(): UseInboxSnapshotResult {
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const prevIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    prevIdsRef.current = loadSeenIds();
    const handle = getOrCreateInboxConnection((frame) => {
      if (frame.type === 'inbox.unread') {
        setSnapshot((prev) =>
          prev === null ? null : { ...prev, unread_count: frame.unread_count }
        );
        return;
      }
      setSnapshot((prev) => {
        const merged = mergeInboxSnapshot(prev, frame.snapshot);
        const onInboxPage = window.location.pathname === '/inbox';
        dispatchInboxSnapshotForToast(prevIdsRef.current, merged.items, onInboxPage);
        const nextIds = new Set<number>(prevIdsRef.current);
        for (const i of merged.items) nextIds.add(i.id);
        prevIdsRef.current = nextIds;
        recordSeenIds(nextIds);
        return merged;
      });
    });
    return (): void => {
      handle.unsubscribe();
    };
  }, []);

  return {
    snapshot,
    items: snapshot?.items ?? [],
    unreadCount: snapshot?.unread_count ?? 0,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

```
npx vitest run src/__tests__/hooks/useInboxSnapshot.test.tsx
```

Expected: PASS (4 tests).

- [ ] **Step 5: Verify check passes**

```
npm run check
```

Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useInboxSnapshot.ts src/__tests__/hooks/useInboxSnapshot.test.tsx
git commit -m "feat(inbox): extract useInboxSnapshot() hook [F2]"
```

---

## Task 3 — `<HubBoard />` extraction (F3, G1)

**Files:**

- Create: `src/components/hub/HubBoard.tsx`
- Modify: `src/pages/Hub.tsx`
- Test: `src/__tests__/regressions/hub-board-render.test.tsx` (new)

**Goal:** Extract the entire data-fetching + render body of `Hub.tsx` (lines 38-237 — the `isHubSnapshot`, `mergeSnapshot`, REST+WS effects, `sendSignal` + handlers, and JSX) into a reusable `<HubBoard />`. `Hub.tsx` becomes a thin page wrapper.

Why extract everything (not just JSX): FloatingHub (F4) needs the same self-fetching behavior — both the page route and the floating window should be mountable in isolation with no required props. Routing guarantees they never co-mount (see Architecture note above).

- [ ] **Step 1: Write a smoke test for HubBoard**

`src/__tests__/regressions/hub-board-render.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import HubBoard from '@/components/hub/HubBoard';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: () => ({ close: () => {}, isOpen: () => false }),
}));

beforeEach(() => {
  fetchMock.mockReset();
});

describe('HubBoard', () => {
  it('renders empty state when REST returns no snapshot', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    render(<HubBoard />);
    await waitFor(() => {
      expect(screen.getByTestId('hub-empty')).toBeInTheDocument();
    });
  });

  it('renders all three bucket sections when REST returns a snapshot', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        snapshot: {
          version: 1,
          ranked_at: Date.now(),
          buckets: { hot: [], warm: [], cool: [] },
        },
      }),
    });
    render(<HubBoard />);
    await waitFor(() => {
      expect(screen.getByTestId('hub-section-hot')).toBeInTheDocument();
    });
    expect(screen.getByTestId('hub-section-warm')).toBeInTheDocument();
    expect(screen.getByTestId('hub-section-cool')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```
npx vitest run src/__tests__/regressions/hub-board-render.test.tsx
```

Expected: FAIL with "Cannot find module '@/components/hub/HubBoard'".

- [ ] **Step 3: Create `HubBoard.tsx` by moving the body of `Hub.tsx`**

`src/components/hub/HubBoard.tsx`:

```tsx
// src/components/hub/HubBoard.tsx
//
// Pure board content extracted from src/pages/Hub.tsx (F3). Self-fetching:
// owns REST first-paint, WS subscription, version-monotonic merge, and
// user-signal POSTs. No required props — the route page and the floating
// window both mount this directly. Routing keeps the two mount points
// mutually exclusive (see docs/specs/hub-fab-inbox-header.md Architecture).

import React, { useCallback, useEffect, useState } from 'react';

import CoolRow from '@/components/hub/CoolRow';
import HotCard from '@/components/hub/HotCard';
import ViewSegment, { type HubView } from '@/components/hub/ViewSegment';
import WarmRow from '@/components/hub/WarmRow';
import { authenticatedFetch } from '@/utils/api';
import { connectHubWs, type HubWsHandle } from '@/utils/hub-ws';
import { createLogger } from '@/utils/logger';

import type { HubSnapshot, UserSignalType } from '@/types/hub';

const log = createLogger('Hub.Board');

const SNOOZE_DEFAULT_MINUTES = 60;

function isHubSnapshot(value: unknown): value is HubSnapshot {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.version !== 'number') return false;
  const b = rec.buckets as Record<string, unknown> | undefined;
  if (!b || typeof b !== 'object') return false;
  return Array.isArray(b.hot) && Array.isArray(b.warm) && Array.isArray(b.cool);
}

function mergeSnapshot(prev: HubSnapshot | null, incoming: HubSnapshot): HubSnapshot {
  if (prev === null) return incoming;
  return incoming.version > prev.version ? incoming : prev;
}

const HubBoard: React.FC = () => {
  const [snapshot, setSnapshot] = useState<HubSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<HubView>('today');

  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      try {
        const res = await authenticatedFetch('/api/hub/state');
        if (!res.ok) {
          log.warn('hub.board: state fetch failed', { status: res.status });
          if (!cancelled) setLoaded(true);
          return;
        }
        const data = (await res.json()) as { snapshot?: unknown };
        if (cancelled) return;
        if (data.snapshot && isHubSnapshot(data.snapshot)) {
          const incoming = data.snapshot;
          setSnapshot((prev) => mergeSnapshot(prev, incoming));
        }
        setLoaded(true);
      } catch (err) {
        log.warn('hub.board: state fetch threw', { err });
        if (!cancelled) setLoaded(true);
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handle: HubWsHandle = connectHubWs((snap: unknown) => {
      if (!isHubSnapshot(snap)) {
        log.warn('hub.board: WS snapshot failed shape check');
        return;
      }
      log.debug('hub.board: ws snapshot received', { version: snap.version });
      setSnapshot((prev) => mergeSnapshot(prev, snap));
    });
    return (): void => handle.close();
  }, []);

  const sendSignal = useCallback(
    async (
      taskRef: string,
      signal: UserSignalType,
      payload?: Record<string, unknown>
    ): Promise<void> => {
      log.info('hub.board: sending user-signal', { taskRef, signal });
      try {
        const body: Record<string, unknown> = { task_ref: taskRef, signal_type: signal };
        if (payload) body.payload = payload;
        const res = await authenticatedFetch('/api/hub/user-signal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          log.warn('hub.board: user-signal failed', { status: res.status, taskRef, signal });
        }
      } catch (err) {
        log.warn('hub.board: user-signal threw', { err, taskRef, signal });
      }
    },
    []
  );

  const onPin = useCallback((tr: string) => void sendSignal(tr, 'pin'), [sendSignal]);
  const onSnooze = useCallback(
    (tr: string) =>
      void sendSignal(tr, 'snooze', {
        until_ts: Date.now() + SNOOZE_DEFAULT_MINUTES * 60 * 1000,
      }),
    [sendSignal]
  );
  const onMarkSeen = useCallback((tr: string) => void sendSignal(tr, 'mark_seen'), [sendSignal]);

  const rankedAt = snapshot?.ranked_at;

  return (
    <div className="h-full overflow-y-auto p-4">
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Conductor Hub</h1>
          <p className="text-xs text-muted-foreground">
            Ranked tasks across all sessions, projects, and schedules.
          </p>
        </div>
        <ViewSegment value={view} onChange={setView} />
      </header>

      {loaded && !snapshot ? (
        <div
          data-testid="hub-empty"
          className="rounded border border-dashed border-zinc-300 p-8 text-center text-sm text-muted-foreground dark:border-zinc-700"
        >
          No ranked tasks yet. The hub agent will run after the next ranking trigger.
        </div>
      ) : null}

      {snapshot ? (
        <div className="space-y-6">
          <section data-testid="hub-section-hot">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Hot ({snapshot.buckets.hot.length})
            </h2>
            <div className="space-y-2">
              {snapshot.buckets.hot.map((card) => (
                <HotCard
                  key={card.task_ref}
                  card={card}
                  rankedAt={rankedAt}
                  onPin={onPin}
                  onSnooze={onSnooze}
                  onMarkSeen={onMarkSeen}
                />
              ))}
              {snapshot.buckets.hot.length === 0 ? (
                <p className="text-xs text-muted-foreground">(empty)</p>
              ) : null}
            </div>
          </section>

          <section data-testid="hub-section-warm">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Warm ({snapshot.buckets.warm.length})
            </h2>
            <div className="space-y-1.5">
              {snapshot.buckets.warm.map((card) => (
                <WarmRow
                  key={card.task_ref}
                  card={card}
                  onPin={onPin}
                  onSnooze={onSnooze}
                  onMarkSeen={onMarkSeen}
                />
              ))}
              {snapshot.buckets.warm.length === 0 ? (
                <p className="text-xs text-muted-foreground">(empty)</p>
              ) : null}
            </div>
          </section>

          <section data-testid="hub-section-cool">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Cool ({snapshot.buckets.cool.length})
            </h2>
            <div className="space-y-1">
              {snapshot.buckets.cool.map((card) => (
                <CoolRow key={card.task_ref} card={card} onMarkSeen={onMarkSeen} />
              ))}
              {snapshot.buckets.cool.length === 0 ? (
                <p className="text-xs text-muted-foreground">(empty)</p>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
};

export default HubBoard;
```

- [ ] **Step 4: Replace the body of `src/pages/Hub.tsx` with a thin wrapper**

```tsx
// src/pages/Hub.tsx
//
// S5b §3.2 — Conductor Hub route entry. The page is a thin shell around
// <HubBoard /> so the same content can mount as a floating window from
// the FAB (see src/components/FloatingHub.tsx).

import React from 'react';

import HubBoard from '@/components/hub/HubBoard';

const Hub: React.FC = () => (
  <main className="mx-auto h-full max-w-3xl">
    <HubBoard />
  </main>
);

export default Hub;
```

- [ ] **Step 5: Run the HubBoard test + existing Hub page tests**

```
npx vitest run src/__tests__/regressions/hub-board-render.test.tsx
npx vitest run -t "Hub" src/__tests__
```

Expected: PASS for the new test; any existing Hub page tests still PASS (or fail in ways that are clearly the extraction, not behavior — if so, port the tests to render `<HubBoard />` directly).

- [ ] **Step 6: Verify check passes**

```
npm run check
```

Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add src/components/hub/HubBoard.tsx src/pages/Hub.tsx src/__tests__/regressions/hub-board-render.test.tsx
git commit -m "refactor(hub): extract HubBoard from Hub page [F3]"
```

---

## Task 4 — `<FloatingHub />` component (F4, G2)

**Files:**

- Create: `src/components/FloatingHub.tsx`
- Test: `src/__tests__/regressions/FloatingHub.test.tsx`

**Goal:** New Floating window following the `FloatingNotebook` convention exactly:

- `useDraggable` + `useResizable` + `bringToFront()`
- Title bar with macOS-style red/yellow/green pseudo-buttons (close/minimize/maximize) AND duplicate `Minimize2 / Maximize2 / X` icon buttons on the right
- localStorage keys: `floatingHubMinimized`, `floatingHubMaximized`, `floatingHubPosition`, `floatingHubSize`
- Title bar shows a `Flame` icon (matching the sidebar entry's icon for continuity), label "Conductor Hub", and an "Open in new tab" link to `/hub` (target="\_blank" rel="noreferrer")
- Default size 800×500, centered
- Body: `<HubBoard />`
- Resize handles on edges + corners (top, bottom, left, right, top-left, top-right, bottom-left, bottom-right)

- [ ] **Step 1: Write the failing test**

`src/__tests__/regressions/FloatingHub.test.tsx`:

```tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import FloatingHub from '@/components/FloatingHub';

vi.mock('@/components/hub/HubBoard', () => ({
  default: () => <div data-testid="hub-board-mock" />,
}));

beforeEach(() => {
  window.localStorage.clear();
});

describe('FloatingHub', () => {
  it('renders nothing when visible=false', () => {
    const { container } = render(<FloatingHub visible={false} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the window + HubBoard when visible=true', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    expect(screen.getByTestId('floating-hub')).toBeInTheDocument();
    expect(screen.getByTestId('hub-board-mock')).toBeInTheDocument();
  });

  it('calls onClose when the close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingHub visible={true} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('floating-hub-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles minimized state when the minimize button is clicked', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    expect(screen.getByTestId('floating-hub-minimize')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('floating-hub-minimize'));
    // After minimize, the HubBoard mock should be unmounted.
    expect(screen.queryByTestId('hub-board-mock')).toBeNull();
  });

  it('toggles maximized state when the maximize button is clicked', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('floating-hub-maximize'));
    expect(window.localStorage.getItem('floatingHubMaximized')).toBe('true');
  });

  it('renders an "Open in new tab" link to /hub', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    const link = screen.getByTestId('floating-hub-open-page');
    expect(link).toHaveAttribute('href', '/hub');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```
npx vitest run src/__tests__/regressions/FloatingHub.test.tsx
```

Expected: FAIL with "Cannot find module '@/components/FloatingHub'".

- [ ] **Step 3: Implement `FloatingHub.tsx`**

`src/components/FloatingHub.tsx`:

```tsx
// src/components/FloatingHub.tsx
//
// Floating window wrapping <HubBoard />. Mirrors the FloatingNotebook
// convention (useDraggable + useResizable + bringToFront + macOS-style
// title bar with min/max/close + duplicate icon-button controls).
// Toggled from the FAB sub-button row in ChatInterface.tsx.

import { ExternalLink, Flame, Maximize2, Minimize2, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import HubBoard from '@/components/hub/HubBoard';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { bringToFront } from '@/utils/windowZIndex';

import type { CSSProperties } from 'react';

interface Position {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}

interface FloatingHubProps {
  onClose?: () => void;
  visible?: boolean;
}

const FloatingHub: React.FC<FloatingHubProps> = ({ onClose, visible = true }) => {
  const [isMinimized, setIsMinimized] = useState(
    () => localStorage.getItem('floatingHubMinimized') === 'true'
  );
  const [isMaximized, setIsMaximized] = useState(
    () => localStorage.getItem('floatingHubMaximized') === 'true'
  );
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: Position;
    size: Size;
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());

  useEffect(() => {
    localStorage.setItem('floatingHubMinimized', String(isMinimized));
  }, [isMinimized]);
  useEffect(() => {
    localStorage.setItem('floatingHubMaximized', String(isMaximized));
  }, [isMaximized]);

  const windowRef = useRef<HTMLDivElement>(null);

  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 800) / 2),
    y: Math.max(50, (window.innerHeight - 500) / 2),
  };
  const defaultSize: Size = { width: 800, height: 500 };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingHubPosition');
  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingHubSize'
  );

  useEffect(() => {
    if (!visible || isMaximized) return;
    const handleResize = (): void => adjustPositionForViewport(size);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, adjustPositionForViewport]);

  useEffect(() => {
    if (!isResizing) return;
    const handlePointerMove = (e: PointerEvent): void => handleResizeMove(e, setPosition);
    document.addEventListener('pointermove', handlePointerMove);
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [isResizing, handleResizeMove, setPosition]);

  const toggleMinimize = useCallback(() => setIsMinimized((v) => !v), []);
  const toggleMaximize = useCallback(() => {
    if (isMaximized) {
      setIsMaximized(false);
      if (beforeMaximize) {
        setPosition(beforeMaximize.position);
        setSize(beforeMaximize.size);
      }
    } else {
      setBeforeMaximize({ position, size });
      setIsMaximized(true);
    }
  }, [isMaximized, position, size, beforeMaximize, setPosition, setSize]);

  const handleFocus = useCallback(() => setZIndex(bringToFront()), []);

  if (!visible) return null;

  const windowStyle: CSSProperties = isMaximized
    ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : {
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${size.width}px`,
        height: isMinimized ? 'auto' : `${size.height}px`,
        zIndex,
      };

  return (
    <div
      ref={windowRef}
      data-testid="floating-hub"
      style={windowStyle}
      onMouseDown={handleFocus}
      className={`
        bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg shadow-2xl
        flex flex-col overflow-hidden
        ${isDragging ? 'opacity-90' : ''}
        ${isMaximized ? 'rounded-none border-0' : ''}
      `}
    >
      {/* Title Bar */}
      <div
        className={`
          bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!isMaximized ? 'cursor-grab' : ''}
          ${isDragging ? 'cursor-grabbing' : ''}
        `}
        onPointerDown={(e) => handlePointerDown(e, windowRef)}
        style={{ touchAction: 'none' }}
        onDoubleClick={toggleMaximize}
      >
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={onClose}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title="Close"
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMinimized ? 'Restore' : 'Minimize'}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>
          <div className="flex items-center space-x-2">
            <Flame size={14} className="text-rose-500" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              Conductor Hub
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-1 window-controls">
          <a
            data-testid="floating-hub-open-page"
            href="/hub"
            target="_blank"
            rel="noreferrer"
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title="Open Hub in a new tab"
          >
            <ExternalLink size={14} />
          </a>
          <button
            data-testid="floating-hub-minimize"
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? 'Restore' : 'Minimize'}
          >
            <Minimize2 size={14} />
          </button>
          <button
            data-testid="floating-hub-maximize"
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? 'Restore' : 'Maximize'}
          >
            <Maximize2 size={14} />
          </button>
          <button
            data-testid="floating-hub-close"
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <HubBoard />
        </div>
      )}

      {/* Resize handles (match FloatingNotebook) */}
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-3 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onPointerDown={(e) => handleResizePointerDown(e, 'top', position)}
          />
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-left', position)}
          />
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-right', position)}
          />
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-left', position)}
          />
        </>
      )}
    </div>
  );
};

export default FloatingHub;
```

- [ ] **Step 4: Run test to verify it passes**

```
npx vitest run src/__tests__/regressions/FloatingHub.test.tsx
```

Expected: PASS (6 tests).

- [ ] **Step 5: Verify check passes**

```
npm run check
```

Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/components/FloatingHub.tsx src/__tests__/regressions/FloatingHub.test.tsx
git commit -m "feat(hub): FloatingHub window wrapping HubBoard [F4]"
```

---

## Task 5 — Hub FAB sub-button (F5, G2)

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

**Goal:** Add a Hub sub-button to the FAB stack (sibling of Outline / Notebook / Memory / Canvas / Harness / Scheduler at lines ~2165–2321). Gated on `useHubEnabled() === true` (hidden while loading and when flag = 0). State persisted to localStorage key `showHub`. Renders `<FloatingHub visible={showHub} onClose={...} />` next to the other floating windows around line 2422.

Behavior identical to the other FAB toggles (showOutline/showNotebook/etc): state initializer reads from localStorage, an effect writes back on change.

- [ ] **Step 1: Add the import line**

In `src/features/chat/components/ChatInterface.tsx` near the existing Floating\* imports (lines 26-30):

```tsx
import FloatingHub from '@/components/FloatingHub';
```

And near other hook imports:

```tsx
import { useHubEnabled } from '@/hooks/useHubEnabled';
```

- [ ] **Step 2: Add the `showHub` state + hook call**

Inside the component body, near the other `showXxx` state declarations (around L436-538):

```tsx
const hubEnabled = useHubEnabled();
const [showHub, setShowHub] = useState(() => localStorage.getItem('showHub') === 'true');
useEffect(() => {
  localStorage.setItem('showHub', String(showHub));
}, [showHub]);
```

- [ ] **Step 3: Add the Hub sub-button inside the FAB sub-button stack**

Insert AFTER the Memory button (around line 2249) and BEFORE the Canvas button (around line 2251). Only render when `hubEnabled === true`:

```tsx
{
  /* Hub — gated on conductor_hub.enabled */
}
{
  hubEnabled === true && (
    <button
      data-testid="fab-hub-button"
      onClick={() => setShowHub((v) => !v)}
      className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
        showHub
          ? 'bg-blue-500 border-blue-500 text-white'
          : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
      }`}
      title="Toggle Conductor Hub"
    >
      <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
        {t('fab.hub', 'Hub')}
      </span>
      <svg
        className="w-4 h-4 flex-shrink-0"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
      </svg>
    </button>
  );
}
```

- [ ] **Step 4: Render `<FloatingHub />` alongside the other floating windows**

Insert AFTER the `<FloatingNotebook />` block (around line 2424) and before `<FloatingMemory />`:

```tsx
{
  /* Floating Hub */
}
{
  showHub && hubEnabled === true && (
    <FloatingHub visible={showHub} onClose={() => setShowHub(false)} />
  );
}
```

- [ ] **Step 5: Write a smoke test for the FAB button gating**

`src/__tests__/regressions/hub-FabEntry.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { resetHubSidebarConfigCache } from '@/components/hub/hubSidebarConfigCache';
import { useHubEnabled } from '@/hooks/useHubEnabled';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

// Minimal harness — exercises the same hook the FAB button gates on, so a
// regression that decouples them shows up here. Full ChatInterface mount is
// too heavy for a unit test; the agent-browser snapshot in F9 covers the
// rendered button.
function HubFabHarness(): JSX.Element {
  const enabled = useHubEnabled();
  if (enabled !== true) return <></>;
  return <button data-testid="fab-hub-button">Hub</button>;
}

beforeEach(() => {
  fetchMock.mockReset();
  resetHubSidebarConfigCache();
});

describe('regression: Hub FAB button gating (vc-14 ported)', () => {
  it('does NOT render the FAB button when conductor_hub.enabled = 0', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 0 }] }),
    });
    render(<HubFabHarness />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('fab-hub-button')).toBeNull();
  });

  it('renders the FAB button when conductor_hub.enabled = 1', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ configs: [{ key: 'conductor_hub.enabled', value: 1 }] }),
    });
    render(<HubFabHarness />);
    await waitFor(() => {
      expect(screen.getByTestId('fab-hub-button')).toBeInTheDocument();
    });
  });

  it('does NOT render before the config arrives (avoids flash)', () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<HubFabHarness />);
    expect(screen.queryByTestId('fab-hub-button')).toBeNull();
  });
});
```

- [ ] **Step 6: Run the new test + check**

```
npx vitest run src/__tests__/regressions/hub-FabEntry.test.tsx
npm run check
```

Expected: 3 PASS + `npm run check` exit 0.

- [ ] **Step 7: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx src/__tests__/regressions/hub-FabEntry.test.tsx
git commit -m "feat(hub): add Hub FAB sub-button + FloatingHub render [F5]"
```

---

## Task 6 — `inboxSlot` prop on TabNavigation (F6, G2)

**Files:**

- Modify: `src/components/TabNavigation.tsx`
- Modify: `src/components/MainContent.tsx`

**Goal:** Add optional `inboxSlot?: ReactNode` prop to `TabNavigation`, render it at the right edge of the header bar (just before the desktop tab group `<div className="flex-shrink-0 hidden sm:block">` at L190). The slot should be visible on ALL viewport widths (mobile too) so the inbox icon is reachable after the sidebar entry is removed. `MainContent.tsx` passes a `<InboxHeaderEntry />` instance into the slot.

NOTE: F6 only wires the slot — F7 implements `<InboxHeaderEntry />`. To keep F6 independently mergeable, this task passes a `null` placeholder; F7 will swap it for the real component.

- [ ] **Step 1: Modify `TabNavigation.tsx` props**

Add to the `TabNavigationProps` interface (around L28):

```tsx
inboxSlot?: React.ReactNode;
```

Destructure it in the props parameter (around L46):

```tsx
const TabNavigation: React.FC<TabNavigationProps> = ({
  activeTab,
  setActiveTab,
  bookmarkState,
  selectedSession,
  selectedProject,
  shouldShowTasksTab,
  isMobile,
  onMenuClick,
  inboxSlot,
}) => {
```

- [ ] **Step 2: Render the slot in the header**

Insert the slot wrapper right BEFORE the `{/* Modern Tab Navigation - Right Side */}` block at L189:

```tsx
{
  /* Inbox slot — visible on all viewport widths */
}
{
  inboxSlot && (
    <div className="flex-shrink-0 mr-2" data-testid="inbox-slot">
      {inboxSlot}
    </div>
  );
}
```

- [ ] **Step 3: Modify `MainContent.tsx` to pass the slot (F6 placeholder)**

Around line 192-201, pass `inboxSlot={null}` for now (real component lands in F7):

```tsx
<TabNavigation
  activeTab={activeTab}
  setActiveTab={setActiveTab}
  selectedSession={selectedSession}
  selectedProject={selectedProject}
  shouldShowTasksTab={taskState.shouldShowTasksTab}
  isMobile={isMobile}
  onMenuClick={onMenuClick}
  bookmarkState={bookmarkState}
  inboxSlot={null}
/>
```

- [ ] **Step 4: Write a smoke test**

`src/__tests__/components/TabNavigation-inboxSlot.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import TabNavigation from '@/components/TabNavigation';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (s: string, fallback?: string) => fallback ?? s }),
}));

vi.mock('@/components/BookmarksPopover', () => ({ default: () => null }));
vi.mock('@/components/ClaudeLogo', () => ({ default: () => null }));
vi.mock('@/components/CodexLogo', () => ({ default: () => null }));
vi.mock('@/components/CursorLogo', () => ({ default: () => null }));
vi.mock('@/components/OpencodeLogo', () => ({ default: () => null }));
vi.mock('@/components/Tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('TabNavigation inboxSlot', () => {
  it('does NOT render the slot wrapper when inboxSlot is null', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={() => {}}
        selectedProject={{ displayName: 'p' }}
        shouldShowTasksTab={false}
        inboxSlot={null}
      />
    );
    expect(screen.queryByTestId('inbox-slot')).toBeNull();
  });

  it('renders the slot wrapper with the provided node', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={() => {}}
        selectedProject={{ displayName: 'p' }}
        shouldShowTasksTab={false}
        inboxSlot={<span data-testid="slot-content">x</span>}
      />
    );
    expect(screen.getByTestId('inbox-slot')).toBeInTheDocument();
    expect(screen.getByTestId('slot-content')).toBeInTheDocument();
  });
});
```

- [ ] **Step 5: Run test + check**

```
npx vitest run src/__tests__/components/TabNavigation-inboxSlot.test.tsx
npm run check
```

Expected: 2 PASS + exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/components/TabNavigation.tsx src/components/MainContent.tsx src/__tests__/components/TabNavigation-inboxSlot.test.tsx
git commit -m "feat(header): add inboxSlot prop to TabNavigation [F6]"
```

---

## Task 7 — `<InboxHeaderEntry />` (F7, G2)

**Files:**

- Create: `src/components/inbox/InboxHeaderEntry.tsx`
- Modify: `src/components/MainContent.tsx`
- Test: `src/__tests__/regressions/InboxHeaderEntry.test.tsx`

**Goal:** Icon + unread badge in the header that opens `InboxPopover` on click and POSTs `/api/inbox/mark-seen` (exactly mirroring the sidebar entry's behavior at lines 65-68). Consumes `useInboxSnapshot()` from F2. Wired into `MainContent.tsx` via the `inboxSlot` prop added in F6.

Visual: a square button with the `Inbox` lucide icon, a rounded badge in the top-right corner showing the unread count (matching the sidebar entry's badge format: hide if 0, "99+" if >99). Popover positioned absolutely below the button.

- [ ] **Step 1: Write the failing test**

`src/__tests__/regressions/InboxHeaderEntry.test.tsx`:

```tsx
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';

const fetchMock = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (url: string, opts?: RequestInit) => fetchMock(url, opts),
}));

const snapshotState: {
  unreadCount: number;
  items: Array<{
    id: number;
    summary: string;
    recommended_action: string;
    target_session_exists: boolean;
    target_session_id: string;
  }>;
} = {
  unreadCount: 0,
  items: [],
};
vi.mock('@/hooks/useInboxSnapshot', () => ({
  useInboxSnapshot: () => ({
    snapshot: null,
    items: snapshotState.items,
    unreadCount: snapshotState.unreadCount,
  }),
}));

beforeEach(() => {
  fetchMock.mockReset();
  snapshotState.unreadCount = 0;
  snapshotState.items = [];
});

function renderWith(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <InboxHeaderEntry />
    </MemoryRouter>
  );
}

describe('InboxHeaderEntry', () => {
  it('does NOT render the badge when unreadCount is 0', () => {
    renderWith();
    expect(screen.queryByTestId('inbox-header-badge')).toBeNull();
  });

  it('renders the badge with the unread count when > 0', () => {
    snapshotState.unreadCount = 5;
    renderWith();
    expect(screen.getByTestId('inbox-header-badge')).toHaveTextContent('5');
  });

  it('caps the badge at "99+"', () => {
    snapshotState.unreadCount = 250;
    renderWith();
    expect(screen.getByTestId('inbox-header-badge')).toHaveTextContent('99+');
  });

  it('POSTs mark-seen when the button is clicked', async () => {
    fetchMock.mockResolvedValue({ ok: true });
    renderWith();
    fireEvent.click(screen.getByTestId('inbox-header-button'));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/inbox/mark-seen', { method: 'POST' });
    });
  });

  it('opens the popover when the button is clicked and closes on second click', () => {
    snapshotState.items = [
      {
        id: 1,
        summary: 'item 1',
        recommended_action: 'handle',
        target_session_exists: true,
        target_session_id: 's1',
      },
    ];
    renderWith();
    expect(screen.queryByText('item 1')).toBeNull();
    fireEvent.click(screen.getByTestId('inbox-header-button'));
    expect(screen.getByText('item 1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('inbox-header-button'));
    expect(screen.queryByText('item 1')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```
npx vitest run src/__tests__/regressions/InboxHeaderEntry.test.tsx
```

Expected: FAIL with "Cannot find module '@/components/inbox/InboxHeaderEntry'".

- [ ] **Step 3: Implement the component**

`src/components/inbox/InboxHeaderEntry.tsx`:

```tsx
// src/components/inbox/InboxHeaderEntry.tsx
//
// Header-bar inbox icon + unread badge + popover (replaces InboxSidebarEntry).
// Snapshot logic lives in useInboxSnapshot (shared singleton WS); this file
// is pure UI + popover toggle + mark-seen POST on open.

import { Inbox as InboxIcon } from 'lucide-react';
import React, { useState } from 'react';

import InboxPopover from '@/components/inbox/InboxPopover';
import { useInboxSnapshot } from '@/hooks/useInboxSnapshot';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('Inbox.HeaderEntry');

function displayBadge(n: number): string {
  if (n <= 0) return '';
  if (n > 99) return '99+';
  return String(n);
}

const InboxHeaderEntry: React.FC = () => {
  const { items, unreadCount } = useInboxSnapshot();
  const [open, setOpen] = useState(false);

  const badge = displayBadge(unreadCount);

  const handleClick = (): void => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    void authenticatedFetch('/api/inbox/mark-seen', { method: 'POST' }).catch((err) => {
      log.warn('inbox.header: mark-seen threw', { err });
    });
  };

  return (
    <div className="relative" data-testid="inbox-header-entry">
      <button
        type="button"
        data-testid="inbox-header-button"
        onClick={handleClick}
        aria-label="Open inbox"
        title="Inbox"
        className="relative p-2 rounded-md text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        <InboxIcon className="w-4 h-4" />
        {badge && (
          <span
            data-testid="inbox-header-badge"
            className="absolute -top-0.5 -right-0.5 min-w-[1rem] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none"
          >
            {badge}
          </span>
        )}
      </button>
      {open && <InboxPopover items={items} onClose={() => setOpen(false)} />}
    </div>
  );
};

export default InboxHeaderEntry;
```

- [ ] **Step 4: Wire it into `MainContent.tsx`**

Add to imports:

```tsx
import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';
```

Replace `inboxSlot={null}` (from F6) with:

```tsx
inboxSlot={<InboxHeaderEntry />}
```

- [ ] **Step 5: Run test + check**

```
npx vitest run src/__tests__/regressions/InboxHeaderEntry.test.tsx
npm run check
```

Expected: 5 PASS + exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/components/inbox/InboxHeaderEntry.tsx src/components/MainContent.tsx src/__tests__/regressions/InboxHeaderEntry.test.tsx
git commit -m "feat(inbox): mount InboxHeaderEntry in MainContent header [F7]"
```

---

## Task 8 — Remove sidebar mounts + delete entry files (F8, G2)

**Files:**

- Modify: `src/components/Sidebar.tsx` (remove L4-5 imports + L303-307 mounts)
- Modify: `src/__tests__/components/sidebar/Sidebar.test.tsx` (remove L160-162 mock block)
- Delete: `src/components/hub/HubSidebarEntry.tsx`
- Delete: `src/components/inbox/InboxSidebarEntry.tsx`
- Delete: `src/__tests__/regressions/hub-SidebarEntry.test.tsx` (replaced by `hub-FabEntry.test.tsx` in F5)

**Goal:** Strip the relocated entries from the sidebar and remove their now-orphan source files. Pre-condition: F4, F5, F7 all merged so replacement mounts are live. The 5s reload latency mentioned in the brief is out of scope — we keep `hubSidebarConfigCache.ts` untouched (it's still consumed by `useHubEnabled`).

- [ ] **Step 1: Verify no other consumers of the entry files**

```
grep -rn "HubSidebarEntry\|InboxSidebarEntry" src/ docs/
```

Expected: matches only in the files listed above + historical plan docs (the latter are read-only artifacts). If any production file outside the listed set references either component, STOP and report — the plan needs revision.

- [ ] **Step 2: Update `src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx`**

Replace all 4 occurrences of `InboxSidebarEntry` with `InboxHeaderEntry`. Update the import accordingly:

```tsx
// Before:
import InboxSidebarEntry from '@/components/inbox/InboxSidebarEntry';
// After:
import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';
```

And the 4 JSX usages (`<InboxSidebarEntry />` → `<InboxHeaderEntry />`). The test mounts the entry inside its harness to exercise the WS handler; the same race fix exists in `useInboxSnapshot` and therefore still holds. Wrap each render in `<MemoryRouter>` if not already (InboxPopover navigates).

- [ ] **Step 3: Run the race test to confirm it still passes**

```
npx vitest run src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx
```

Expected: PASS (whatever count was originally there).

- [ ] **Step 4: Remove the mounts + imports from `Sidebar.tsx`**

Delete L4-5:

```tsx
import HubSidebarEntry from '@/components/hub/HubSidebarEntry';
import InboxSidebarEntry from '@/components/inbox/InboxSidebarEntry';
```

Delete L303-307 (the two JSX blocks + their comments).

- [ ] **Step 5: Remove the now-unused mock from `Sidebar.test.tsx`**

Delete L160-162:

```tsx
vi.mock('@/components/inbox/InboxSidebarEntry', () => ({
  default: () => null,
}));
```

- [ ] **Step 6: Delete the entry component files + the old gating test**

```bash
git rm src/components/hub/HubSidebarEntry.tsx
git rm src/components/inbox/InboxSidebarEntry.tsx
git rm src/__tests__/regressions/hub-SidebarEntry.test.tsx
```

- [ ] **Step 7: Run check + full sidebar + inbox test groups**

```
npm run check
npx vitest run src/__tests__/components/sidebar/
npx vitest run src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx
npx vitest run src/__tests__/regressions/InboxHeaderEntry.test.tsx
```

Expected: exit 0 + all PASS.

- [ ] **Step 8: Commit**

```bash
git add -u src/components/Sidebar.tsx src/__tests__/components/sidebar/Sidebar.test.tsx src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx
git commit -m "refactor(sidebar): remove HubSidebarEntry+InboxSidebarEntry mounts and files [F8]"
```

---

## Task 9 — UI smoke verification (F9, G2)

**Files:**

- No source changes — agent-browser smoke check + final type/lint sweep.

**Goal:** Run the regression tests added in F1-F8 together, then capture an agent-browser snapshot proving (a) the Hub FAB sub-button is visible (when `conductor_hub.enabled=1`) and FloatingHub opens on click, (b) the inbox icon is visible in the header bar with the correct badge state.

Test credentials: `test` / `test1234`. Always pass `--session hub-fab-inbox-header-<intent>` to every agent-browser command. Close the session when done.

- [ ] **Step 1: Run the full feature test suite**

```
npx vitest run \
  src/__tests__/hooks/useHubEnabled.test.tsx \
  src/__tests__/hooks/useInboxSnapshot.test.tsx \
  src/__tests__/regressions/hub-board-render.test.tsx \
  src/__tests__/regressions/FloatingHub.test.tsx \
  src/__tests__/regressions/hub-FabEntry.test.tsx \
  src/__tests__/components/TabNavigation-inboxSlot.test.tsx \
  src/__tests__/regressions/InboxHeaderEntry.test.tsx \
  src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx \
  src/__tests__/components/sidebar/
```

Expected: all PASS.

- [ ] **Step 2: Run final type/lint sweep**

```
npm run check
```

Expected: exit 0.

- [ ] **Step 3: agent-browser snapshot — FAB sub-button shows Hub**

1. Read `.claude-code-ui/dev-server.json` to find the dev server URL (do NOT start/stop the server — it's owned by the parent session).
2. Use the `agent-browser` skill with `--session hub-fab-inbox-header-fab-snapshot`.
3. Log in as `test` / `test1234`.
4. Open a chat session (any existing project).
5. Hover the FAB to expand the sub-button stack.
6. Take a snapshot/screenshot showing the Hub button alongside Outline / Notebook / Memory / Canvas / Harness / Scheduler.
7. Click the Hub button. Verify `<FloatingHub />` opens with the title bar "Conductor Hub" and the `<HubBoard />` content (or "No ranked tasks yet" empty state).
8. Click the "Open in new tab" link icon. Verify a new tab opens at `/hub`.
9. Close the agent-browser session.

Expected: snapshot artifacts saved; manual confirmation that all four checks above pass.

- [ ] **Step 4: agent-browser snapshot — Inbox icon in header**

1. Use the `agent-browser` skill with `--session hub-fab-inbox-header-inbox-snapshot`.
2. Log in as `test` / `test1234`.
3. Open a chat session.
4. Verify the inbox icon is visible in the header bar (right side, before the tab group).
5. If there are unread items, verify the badge shows the correct count.
6. Click the inbox icon. Verify `<InboxPopover />` opens with up to 5 items + "View all" link.
7. Verify the sidebar no longer contains a Hub or Inbox entry.
8. Close the agent-browser session.

Expected: snapshot artifacts saved; manual confirmation that all four checks above pass.

- [ ] **Step 5: Final commit (smoke verification log)**

If the agent-browser runs produce artifacts worth keeping (screenshots, transcripts), commit them under `docs/superpowers/trial/hub-fab-inbox-header-<timestamp>.md` with the snapshot paths and the conclusion ("all checks pass"). Otherwise, no commit needed — F9 is verification-only.

```bash
# (Optional) if artifacts saved:
git add docs/superpowers/trial/hub-fab-inbox-header-*.md
git commit -m "test(hub-fab-inbox): smoke verification artifacts [F9]"
```

---

## Self-Review

**Spec coverage:** Every decision in the parent brief maps to a task:

- Hub → FAB sub-button + FloatingHub → F4, F5
- Inbox → header icon + badge + popover → F6, F7
- Sidebar mounts removed → F8
- `/hub` and `/inbox` routes kept → unchanged in App.tsx (verified during exploration)
- `conductor_hub.enabled` gating preserved → F1 + F5 (`hubEnabled === true` check on the FAB button)
- `hubSidebarConfigCache.ts` untouched → F1 only consumes it via `fetchConductorHubEnabled`
- No backend files touched → all tasks are frontend-only
- Existing `InboxPopover.tsx` reused verbatim → F7

**Type consistency:** Component names and hook signatures are stable across tasks:

- `useHubEnabled(): boolean | null` — referenced consistently in F1 + F5.
- `useInboxSnapshot(): { snapshot, items, unreadCount }` — referenced consistently in F2 + F7.
- `HubBoard: React.FC<{}>` — no required props, referenced consistently in F3 + F4 + F5.
- `FloatingHub: React.FC<FloatingHubProps>` with `visible?: boolean; onClose?: () => void` — referenced consistently in F4 + F5.
- `inboxSlot?: ReactNode` prop name consistent across F6 + F7.
- localStorage keys: `showHub`, `floatingHubMinimized`, `floatingHubMaximized`, `floatingHubPosition`, `floatingHubSize` — referenced consistently in F4 + F5.
- testids: `floating-hub`, `floating-hub-close`, `floating-hub-minimize`, `floating-hub-maximize`, `floating-hub-open-page`, `fab-hub-button`, `inbox-header-entry`, `inbox-header-button`, `inbox-header-badge`, `inbox-slot` — all consistent.

**No placeholders:** Every code block in the plan is complete and executable as-is. Every step has either a code block, a concrete shell command with expected output, or a verification step naming the file to inspect.
