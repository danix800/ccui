// src/utils/inbox-toast-seen.ts
//
// followup-d2 finding (e) — persist "the user has already been notified
// about these inbox items" set to `sessionStorage` so the in-component
// `prevIdsRef` Set can be hydrated across full page reloads, WS
// reconnects, and StrictMode remounts.
//
// Without persistence, two concrete bugs surface:
//
//   1. **Noisy reload**: every full reload re-fires a toast for every
//      currently-unread high-severity item, because the fresh mount has
//      `prevIdsRef = new Set()`, so the diff against the initial WS
//      snapshot marks all items as "new".
//
//   2. **vc-28 race**: if a high-severity item is broadcast in the same
//      window that a brand-new WS socket is initializing (e.g. right after
//      a route change), the initial snapshot from the fresh socket already
//      contains the just-emitted item, and the dispatcher's diff against
//      the freshly-initialised empty `prevIdsRef` is unreliable in
//      StrictMode (two consecutive setSnapshot updaters mutate the ref
//      between calls).
//
// `sessionStorage` (NOT `localStorage`) intentionally — toast suppression
// is per-tab, never cross-tab. A second tab opened to the app SHOULD see
// the same items as fresh-to-it and toast accordingly.

const KEY = 'ccui.inbox.toast_seen_ids';
const MAX_STORED = 500;

export const SEEN_IDS_STORAGE_KEY = KEY;

function getStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Read the persisted set. Empty set on missing key / malformed JSON / no
 *  sessionStorage (e.g. SSR, privacy-mode browser). */
export function loadSeenIds(): Set<number> {
  const storage = getStorage();
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const out = new Set<number>();
    for (const v of parsed) {
      if (typeof v === 'number' && Number.isFinite(v)) out.add(v);
    }
    return out;
  } catch {
    return new Set();
  }
}

/** Persist the set. Caps to the MAX_STORED highest IDs (item IDs are
 *  monotonic auto-increments, so highest === newest — LRU by birth-order
 *  is a good enough proxy without needing per-item timestamps). */
export function persistSeenIds(ids: Iterable<number>): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const arr = Array.from(new Set(ids))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      .sort((a, b) => b - a)
      .slice(0, MAX_STORED);
    storage.setItem(KEY, JSON.stringify(arr));
  } catch {
    // QuotaExceeded or sandboxed: nothing we can do, silently drop.
  }
}

/** Merge new IDs into the persisted set in one shot. */
export function recordSeenIds(newIds: Iterable<number>): Set<number> {
  const merged = loadSeenIds();
  for (const id of newIds) merged.add(id);
  persistSeenIds(merged);
  return merged;
}

/** TEST-ONLY: clear the persisted seen-id set. */
export function __test_clearSeenIds(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(KEY);
  } catch {
    /* ignored */
  }
}
