// src/pages/Inbox.tsx
//
// S6 Triage Inbox page — orchestrates REST first-paint, WS subscription,
// mark-seen on mount, and tab switch between Active/History.
//
// Behavior mirrors Hub.tsx (REST+WS race, version-monotonic merge) plus:
//   - On mount: POST /api/inbox/mark-seen to clear unread (vc-13)
//   - When WS frame arrives while user is on /inbox: suppress toast (vc-15)
//   - History tab: paginated cursor scroll (vc-18)
//   - Active list: handle/dismiss POST + optimistic remove; goto-session
//     navigates to /session/:id (vc-04, vc-17)

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';

import { dispatchInboxSnapshotForToast } from '@/components/inbox/inbox-toast-queue';
import InboxEmpty from '@/components/inbox/InboxEmpty';
import InboxHistoryList from '@/components/inbox/InboxHistoryList';
import InboxRow from '@/components/inbox/InboxRow';
import InboxTabs, { type InboxTab } from '@/components/inbox/InboxTabs';
import { authenticatedFetch } from '@/utils/api';
import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';
import { loadSeenIds, recordSeenIds } from '@/utils/inbox-toast-seen';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';
import { createLogger } from '@/utils/logger';

import type { InboxItem, InboxSnapshot, InboxWsFrame } from '@/types/inbox';

const log = createLogger('Inbox.Page');

function isInboxSnapshot(v: unknown): v is InboxSnapshot {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.version === 'number' && typeof r.unread_count === 'number' && Array.isArray(r.items)
  );
}

// Override-2: real `InboxWsFrame` is a discriminated wrapper. Plan's
// isInboxSnapshot would silently drop every frame because the snapshot
// payload is nested under `.snapshot`. Mirror InboxHeaderEntry/useInboxSnapshot.
function isSnapshotFrame(v: unknown): v is Extract<InboxWsFrame, { type: 'inbox.snapshot' }> {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return r.type === 'inbox.snapshot' && isInboxSnapshot(r.snapshot);
}

function isUnreadFrame(v: unknown): v is Extract<InboxWsFrame, { type: 'inbox.unread' }> {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return r.type === 'inbox.unread' && typeof r.unread_count === 'number';
}

const Inbox: React.FC = () => {
  const { t } = useTranslation('conductor');
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<InboxTab>('active');
  const location = useLocation();
  const navigate = useNavigate();
  const prevIdsRef = useRef<Set<number>>(new Set());

  // REST first paint (vc-17)
  useEffect(() => {
    let cancelled = false;
    // finding (e) fix: hydrate from sessionStorage BEFORE the REST/WS race
    // so reload/route-change cannot regress the toast diff (parallel to
    // InboxHeaderEntry; see src/utils/inbox-toast-seen.ts).
    prevIdsRef.current = loadSeenIds();
    void (async (): Promise<void> => {
      try {
        const res = await authenticatedFetch('/api/inbox/active');
        if (!res.ok) {
          log.warn('inbox.page: active fetch failed', { status: res.status });
          if (!cancelled) setLoaded(true);
          return;
        }
        const data: unknown = await res.json();
        if (cancelled) return;
        if (isInboxSnapshot(data)) {
          setSnapshot((prev) => mergeInboxSnapshot(prev, data));
          // Union with the persisted seen-ids so REST-only items also get
          // recorded as "the user has seen this listing".
          const nextIds = new Set<number>(prevIdsRef.current);
          for (const i of data.items) nextIds.add(i.id);
          prevIdsRef.current = nextIds;
          recordSeenIds(nextIds);
        }
        setLoaded(true);
      } catch (err) {
        log.warn('inbox.page: active fetch threw', { err });
        if (!cancelled) setLoaded(true);
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, []);

  // mark-seen on mount (vc-13)
  useEffect(() => {
    void (async (): Promise<void> => {
      try {
        await authenticatedFetch('/api/inbox/mark-seen', { method: 'POST' });
      } catch (err) {
        log.warn('inbox.page: mark-seen threw', { err });
      }
    })();
  }, []);

  // WS subscription (vc-15 toast suppression depends on location.pathname).
  // Override-3: getOrCreateInboxConnection returns an InboxWsHandle.
  useEffect(() => {
    const onInboxPage = (): boolean => location.pathname.startsWith('/inbox');
    const handle = getOrCreateInboxConnection((frame: unknown) => {
      // Override-2: handle both wrapped frame shapes.
      if (isUnreadFrame(frame)) {
        setSnapshot((prev) =>
          prev === null ? null : { ...prev, unread_count: frame.unread_count }
        );
        return;
      }
      if (!isSnapshotFrame(frame)) return;
      const incoming = frame.snapshot;
      setSnapshot((prev) => {
        const merged = mergeInboxSnapshot(prev, incoming);
        // Dispatch toast comparison only when snapshot actually advanced.
        if (merged === incoming) {
          dispatchInboxSnapshotForToast(prevIdsRef.current, incoming.items, onInboxPage());
          // finding (e): union into the persisted seen-ids so subsequent
          // mounts / reconnects don't re-toast already-shown items.
          const nextIds = new Set<number>(prevIdsRef.current);
          for (const i of incoming.items) nextIds.add(i.id);
          prevIdsRef.current = nextIds;
          recordSeenIds(nextIds);
        }
        return merged;
      });
    });
    return (): void => {
      handle.unsubscribe();
    };
  }, [location.pathname]);

  // Override-4: InboxRow expects onHandle/onDismiss/onGotoSession.
  // Backend POST + optimistic local removal; WS broadcast reconciles.
  const onHandle = useCallback((id: number): void => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, items: prev.items.filter((i) => i.id !== id) };
    });
    void (async (): Promise<void> => {
      try {
        await authenticatedFetch(`/api/inbox/${id}/handle`, { method: 'POST' });
      } catch (err) {
        log.warn('inbox.page: handle POST threw', { err, id });
      }
    })();
  }, []);

  const onDismiss = useCallback((id: number): void => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, items: prev.items.filter((i) => i.id !== id) };
    });
    void (async (): Promise<void> => {
      try {
        await authenticatedFetch(`/api/inbox/${id}/dismiss`, { method: 'POST' });
      } catch (err) {
        log.warn('inbox.page: dismiss POST threw', { err, id });
      }
    })();
  }, []);

  const onGotoSession = useCallback(
    (sessionId: string): void => {
      navigate(`/session/${encodeURIComponent(sessionId)}`);
    },
    [navigate]
  );

  const activeItems = useMemo<InboxItem[]>(() => snapshot?.items ?? [], [snapshot]);
  const unreadCount = snapshot?.unread_count ?? 0;

  return (
    <main className="mx-auto h-full max-w-3xl overflow-y-auto p-4">
      <header className="mb-4">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold">{t('inbox.title')}</h1>
          {/* finding (c): canonical badge so agent-browser can assert unread
              count on the standalone /inbox route (sidebar entry is not
              mounted here). Updates on WS `inbox.unread` and snapshot frames
              via the same `snapshot.unread_count` field that drives the
              sidebar badge. */}
          <span
            data-testid="inbox-unread-count"
            data-unread-count={unreadCount}
            className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-xs font-bold ${
              unreadCount > 0
                ? 'bg-rose-600 text-white'
                : 'border border-border text-muted-foreground'
            }`}
            aria-label={t('inbox.unreadAria', { count: unreadCount })}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{t('inbox.subtitle')}</p>
      </header>
      <InboxTabs value={tab} onChange={setTab} activeCount={activeItems.length} />

      {tab === 'active' && (
        <div className="mt-4 space-y-2" data-testid="inbox-active">
          {loaded && activeItems.length === 0 ? <InboxEmpty /> : null}
          {activeItems.map((item) => (
            <InboxRow
              key={item.id}
              item={item}
              onHandle={onHandle}
              onDismiss={onDismiss}
              onGotoSession={onGotoSession}
            />
          ))}
        </div>
      )}

      {tab === 'history' && (
        <div className="mt-4" data-testid="inbox-history">
          {/* Override-5: InboxHistoryList requires onGotoSession. */}
          <InboxHistoryList onGotoSession={onGotoSession} />
        </div>
      )}
    </main>
  );
};

export default Inbox;
