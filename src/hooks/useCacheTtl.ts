/**
 * Hook to compute prompt cache TTL countdown for a session.
 *
 * Derives the last cache activity time from the most recent assistant message
 * in the chat. On Vertex AI, every API call uses prompt caching (ephemeral_5m),
 * so the last assistant message timestamp ≈ last cache interaction.
 *
 * TTL = lastAssistantMessageTime + 5 minutes.
 */

import { useEffect, useMemo, useState } from 'react';

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface MessageLike {
  type?: string;
  role?: string;
  timestamp?: string | number | Date;
}

export interface CacheTtlState {
  /** Milliseconds remaining until cache expires. Null if no assistant messages. */
  remainingMs: number | null;
  /** Whether the cache has expired (remaining <= 0 but activity was recorded). */
  expired: boolean;
  /** The last cache activity timestamp (epoch ms), or null. */
  lastActivityAt: number | null;
}

export function useCacheTtl(messages: MessageLike[]): CacheTtlState {
  // Find the last assistant message timestamp
  const lastActivityAt = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if ((msg.type ?? msg.role) === 'assistant') {
        const ts = new Date(msg.timestamp as string | number).getTime();
        if (Number.isFinite(ts)) return ts;
      }
    }
    return null;
  }, [messages]);

  const [now, setNow] = useState(Date.now());

  // Tick every second when there's a valid lastActivityAt
  useEffect(() => {
    if (lastActivityAt === null) return;

    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [lastActivityAt]);

  const remainingMs = lastActivityAt !== null ? lastActivityAt + CACHE_TTL_MS - now : null;

  return {
    remainingMs: remainingMs !== null ? Math.max(0, remainingMs) : null,
    expired: remainingMs !== null && remainingMs <= 0,
    lastActivityAt,
  };
}
