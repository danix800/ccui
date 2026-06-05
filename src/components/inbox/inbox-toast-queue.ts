// src/components/inbox/inbox-toast-queue.ts
//
// S6 spec §8.2 — non-component module owning the singleton toast queue.
// Split from InboxToast.tsx so the .tsx file remains
// react-refresh/only-export-components compliant.

import { shouldFireToast } from '@/utils/inbox-severity';
import { createLogger } from '@/utils/logger';

import type { InboxItem } from '@/types/inbox';

const log = createLogger('Inbox.Toast');

export const MAX_VISIBLE = 3;
export const AUTO_DISMISS_MS = 4000;

export type Subscriber = (queue: InboxItem[]) => void;

let queue: InboxItem[] = [];
const subscribers = new Set<Subscriber>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function notify(): void {
  for (const s of subscribers) {
    try {
      s([...queue]);
    } catch (err) {
      log.warn('inbox-toast: subscriber threw', { err });
    }
  }
}

export function subscribeToasts(sub: Subscriber): () => void {
  subscribers.add(sub);
  sub([...queue]);
  return (): void => {
    subscribers.delete(sub);
  };
}

export function dismissToast(id: number): void {
  const t = timers.get(id);
  if (t !== undefined) {
    clearTimeout(t);
    timers.delete(id);
  }
  queue = queue.filter((i) => i.id !== id);
  notify();
}

export function showInboxToast(item: InboxItem): void {
  if (queue.some((i) => i.id === item.id)) return;
  queue.push(item);
  while (queue.length > MAX_VISIBLE) {
    const dropped = queue.shift();
    if (dropped) {
      const t = timers.get(dropped.id);
      if (t !== undefined) {
        clearTimeout(t);
        timers.delete(dropped.id);
      }
    }
  }
  const timer = setTimeout(() => dismissToast(item.id), AUTO_DISMISS_MS);
  timers.set(item.id, timer);
  notify();
}

/** Snapshot diff helper — invoked by Inbox.tsx and InboxSidebarEntry.tsx
 *  on every WS frame. New items with severity_effective ∈ {high, critical}
 *  fire a toast, unless the user is currently on /inbox. */
export function dispatchInboxSnapshotForToast(
  prevIds: Set<number>,
  items: InboxItem[],
  onInboxPage: boolean
): void {
  if (onInboxPage) return;
  for (const item of items) {
    if (prevIds.has(item.id)) continue;
    if (shouldFireToast(item.severity_effective)) showInboxToast(item);
  }
}

/** TEST-ONLY helpers. */
export function __test_resetToasts(): void {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  queue = [];
  notify();
}
export function __test_inspectQueue(): InboxItem[] {
  return [...queue];
}
