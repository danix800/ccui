import { useCallback, useState } from 'react';

const STORAGE_KEY = 'pinned-sessions';

type PinnedMap = Record<string, number>;

function readPinnedSessions(): PinnedMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writePinnedSessions(map: PinnedMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // localStorage full or unavailable — silently ignore
  }
}

export function usePinnedSessions() {
  const [pinnedMap, setPinnedMap] = useState<PinnedMap>(readPinnedSessions);

  const isPinned = useCallback((sessionId: string) => sessionId in pinnedMap, [pinnedMap]);

  const togglePin = useCallback((sessionId: string) => {
    setPinnedMap((prev) => {
      const next = { ...prev };
      if (sessionId in next) {
        delete next[sessionId];
      } else {
        next[sessionId] = Date.now();
      }
      writePinnedSessions(next);
      return next;
    });
  }, []);

  return { pinnedMap, isPinned, togglePin } as const;
}
