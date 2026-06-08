// src/hooks/useInboxSnapshot.ts
//
// Shared inbox state for any component that needs the live snapshot
// (header icon, sidebar entry, etc.). Owns the WS subscription, the
// inbox.unread fast-path, sessionStorage seen-id hydration, and the
// toast-queue dispatch.
//
// Lifted from the former sidebar inbox component so the snapshot race
// fix (finding (e), vc-28) survives the relocation to InboxHeaderEntry.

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
