// src/utils/inbox-merge-snapshot.ts
//
// S6 spec §5.3 — monotonic merge mirroring Hub.tsx:50-56. Strictly
// keeps the higher version; equal-version frames are dropped (prev
// wins) to match the S5b HK-2 race-fix pattern verbatim.

import type { InboxSnapshot } from '@/types/inbox';

export function mergeInboxSnapshot(
  prev: InboxSnapshot | null,
  incoming: InboxSnapshot
): InboxSnapshot {
  if (prev === null) return incoming;
  return incoming.version > prev.version ? incoming : prev;
}
