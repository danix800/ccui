// src/__tests__/regressions/inbox-merge-snapshot.test.ts
//
// vc-12 mirror — monotonic snapshot merge on the client.

import { describe, expect, it } from 'vitest';

import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';

import type { InboxSnapshot } from '@/types/inbox';

function snap(version: number): InboxSnapshot {
  return { version, fetched_at: 0, unread_count: 0, items: [] };
}

describe('regression: mergeInboxSnapshot (vc-12 mirror)', () => {
  it('keeps the higher-version snapshot when prev is null', () => {
    const merged = mergeInboxSnapshot(null, snap(3));
    expect(merged.version).toBe(3);
  });

  it('drops an older incoming snapshot', () => {
    const merged = mergeInboxSnapshot(snap(5), snap(4));
    expect(merged.version).toBe(5);
  });

  it('drops a tie (equal version) and keeps prev — matches Hub.tsx:53', () => {
    const prev = snap(5);
    expect(mergeInboxSnapshot(prev, snap(5))).toBe(prev);
  });

  it('accepts a strictly-newer incoming snapshot', () => {
    expect(mergeInboxSnapshot(snap(5), snap(6)).version).toBe(6);
  });
});
