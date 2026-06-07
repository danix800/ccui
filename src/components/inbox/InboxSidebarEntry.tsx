// src/components/inbox/InboxSidebarEntry.tsx
//
// S6 spec §6.4 + §8.1 — sidebar nav entry with unread badge.
// Subscribes to the shared inbox-ws singleton; on click opens the
// InboxPopover and POSTs mark-seen.

import { Inbox as InboxIcon } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { dispatchInboxSnapshotForToast } from '@/components/inbox/inbox-toast-queue';
import InboxPopover from '@/components/inbox/InboxPopover';
import { authenticatedFetch } from '@/utils/api';
import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';
import { loadSeenIds, recordSeenIds } from '@/utils/inbox-toast-seen';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';

import type { InboxItem, InboxSnapshot } from '@/types/inbox';

function displayBadge(n: number): string {
  if (n <= 0) return '';
  if (n > 99) return '99+';
  return String(n);
}

const InboxSidebarEntry: React.FC = () => {
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [open, setOpen] = useState(false);
  const prevIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    // finding (e) fix: hydrate prevIdsRef from sessionStorage so the toast
    // diff is resilient to WS reconnects, route changes, and full page
    // reloads. Without hydration, every mount re-fires toasts for every
    // currently-unread high-severity item (noisy reload), and the vc-28
    // race where the just-emitted item appears in the initial snapshot
    // can suppress the very toast it should produce.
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

  const items: InboxItem[] = snapshot?.items ?? [];
  const badge = displayBadge(snapshot?.unread_count ?? 0);

  const handleOpen = (): void => {
    setOpen(true);
    void authenticatedFetch('/api/inbox/mark-seen', { method: 'POST' });
  };

  return (
    <div
      className="relative border-b border-border px-3 py-2 md:px-2"
      data-testid="inbox-sidebar-entry"
    >
      <div className="flex items-center gap-2">
        <Link
          to="/inbox"
          className="flex grow items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
        >
          <InboxIcon className="h-4 w-4 text-sky-500" />
          <span>Inbox</span>
          {badge && (
            <span className="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
              {badge}
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={open ? () => setOpen(false) : handleOpen}
          aria-label="Open inbox popover"
          className="rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent"
        >
          ⌄
        </button>
      </div>
      {open && <InboxPopover items={items} onClose={() => setOpen(false)} />}
    </div>
  );
};

export default InboxSidebarEntry;
