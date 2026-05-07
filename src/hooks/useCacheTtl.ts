/**
 * Hook to track prompt cache TTL countdown per session.
 *
 * Each time a token.budget event reports cacheReadTokens > 0 or cacheCreationTokens > 0,
 * we record the timestamp as "lastCacheActivityAt" for that session (persisted to localStorage).
 * The hook then ticks every second to compute remaining TTL (5 minutes from last activity).
 */

import { useEffect, useRef, useState } from 'react';

import { createLogger } from '@/utils/logger';

import type { TokenBudget } from '@/features/chat/types';

const log = createLogger('useCacheTtl');

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function storageKey(sessionId: string): string {
  return `cache_ttl_${sessionId}`;
}

export interface CacheTtlState {
  /** Milliseconds remaining until cache expires. Null if no cache activity recorded. */
  remainingMs: number | null;
  /** Whether the cache has expired (remaining <= 0 but activity was recorded). */
  expired: boolean;
  /** The last cache activity timestamp (epoch ms), or null. */
  lastActivityAt: number | null;
}

export function useCacheTtl(sessionId: string | null, tokenBudget: TokenBudget): CacheTtlState {
  const [state, setState] = useState<CacheTtlState>({
    remainingMs: null,
    expired: false,
    lastActivityAt: null,
  });

  // Track the latest tokenBudget to detect cache activity changes
  const prevBudgetRef = useRef<TokenBudget>(null);

  // Load persisted lastCacheActivityAt when sessionId changes
  useEffect(() => {
    if (!sessionId) {
      setState({ remainingMs: null, expired: false, lastActivityAt: null });
      return;
    }

    try {
      const stored = localStorage.getItem(storageKey(sessionId));
      if (stored) {
        const ts = parseInt(stored, 10);
        if (Number.isFinite(ts)) {
          const remaining = ts + CACHE_TTL_MS - Date.now();
          setState({
            remainingMs: remaining > 0 ? remaining : 0,
            expired: remaining <= 0,
            lastActivityAt: ts,
          });
          return;
        }
      }
    } catch (e) {
      log.warn('Failed to read cache TTL from localStorage', { err: e });
    }

    setState({ remainingMs: null, expired: false, lastActivityAt: null });
  }, [sessionId]);

  // Detect cache activity from tokenBudget updates
  useEffect(() => {
    if (!sessionId || !tokenBudget) return;

    const cacheRead = tokenBudget.cacheReadTokens ?? 0;
    const cacheCreation = tokenBudget.cacheCreationTokens ?? 0;

    // Only update when there's actual cache activity
    if (cacheRead > 0 || cacheCreation > 0) {
      // Check if this is a new budget update (not the same reference)
      const prev = prevBudgetRef.current;
      if (prev === tokenBudget) return;

      const now = Date.now();
      log.debug('Cache activity detected, updating TTL', {
        sessionId,
        cacheRead,
        cacheCreation,
      });

      try {
        localStorage.setItem(storageKey(sessionId), String(now));
      } catch (e) {
        log.warn('Failed to persist cache TTL', { err: e });
      }

      setState({
        remainingMs: CACHE_TTL_MS,
        expired: false,
        lastActivityAt: now,
      });
    }

    prevBudgetRef.current = tokenBudget;
  }, [sessionId, tokenBudget]);

  // Tick every second to update countdown
  useEffect(() => {
    if (!state.lastActivityAt) return;

    const tick = () => {
      const remaining = state.lastActivityAt! + CACHE_TTL_MS - Date.now();
      setState((prev) => ({
        ...prev,
        remainingMs: remaining > 0 ? remaining : 0,
        expired: remaining <= 0,
      }));
    };

    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [state.lastActivityAt]);

  return state;
}
