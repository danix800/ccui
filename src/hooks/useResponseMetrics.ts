import { useCallback, useRef, useSyncExternalStore } from 'react';

import type { ResponseMetrics } from '@/types/messageHandlers';

/**
 * Simple store for per-session response metrics received via WebSocket.
 * Keyed by sessionId → latest ResponseMetrics.
 */
const metricsMap = new Map<string, ResponseMetrics>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyAll() {
  for (const listener of listeners) listener();
}

export function setResponseMetrics(sessionId: string, metrics: ResponseMetrics): void {
  metricsMap.set(sessionId, metrics);
  notifyAll();
}

/**
 * Hook to get the latest response metrics for a session.
 */
export function useResponseMetrics(sessionId: string | undefined): ResponseMetrics | null {
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;

  const getSnapshot = useCallback(() => {
    if (!sessionIdRef.current) return null;
    return metricsMap.get(sessionIdRef.current) ?? null;
  }, []);

  return useSyncExternalStore(subscribe, getSnapshot);
}

/**
 * Format TTFT for display: < 1000ms → '890ms', >= 1000ms → '1.2s'
 */
export function formatTtft(ttftMs: number): string {
  if (ttftMs < 1000) {
    return `${Math.round(ttftMs)}ms`;
  }
  return `${(ttftMs / 1000).toFixed(1)}s`;
}

/**
 * Format TPS for display: rounded to integer with suffix
 */
export function formatTps(tps: number): string {
  return `${Math.round(tps)} tok/s`;
}
