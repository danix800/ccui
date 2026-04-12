import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useObservability');

// ── Types ──────────────────────────────────────────────────────────────────

export interface ObservabilityData {
  injection: {
    totalEvents: number;
    ftsHitRate: number;
    fallbackRate: number;
    emptyRate: number;
    avgInjectedCount: number;
    filterRate: number;
  };
  feedback: {
    relevance: { positive: number; negative: number };
    quality: { positive: number; negative: number };
    bySource: { human: number; agent: number };
  };
  thresholds: Array<{
    key: string;
    value: number;
    minBound: number | null;
    maxBound: number | null;
    updatedAt: string;
    updatedBy: string | null;
  }>;
  recentAdjustments: Array<{
    configKey: string;
    oldValue: number;
    newValue: number;
    reason: string;
    timestamp: string;
  }>;
  extraction?: {
    totalExtracted: number;
    sessionsProcessed: number;
    pendingSessions: number;
    survivalRate: number;
    citationRate: number;
    avgCurrentConfidence: number;
    dedupSkipRate: number;
  };
  sourceBreakdown?: Record<string, number>;
}

// ── Hook ───────────────────────────────────────────────────────────────────

const REFRESH_INTERVAL_S = 60; // 60 seconds

export function useObservability(
  days: number,
  enabled: boolean
): {
  data: ObservabilityData | null;
  isLoading: boolean;
  error: string | null;
  nextRefreshIn: number;
  refresh: () => Promise<void>;
} {
  const [data, setData] = useState<ObservabilityData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState(0);
  const [nextRefreshIn, setNextRefreshIn] = useState(REFRESH_INTERVAL_S);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await authenticatedFetch(`/api/internal/knowledge/observability?days=${days}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as ObservabilityData;
      setData(json);
      setLastFetchedAt(Date.now());
      setNextRefreshIn(REFRESH_INTERVAL_S);
      log.debug('Observability data fetched', { days, totalEvents: json.injection.totalEvents });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      log.error('Failed to fetch observability data', { err: msg });
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  // Fetch on mount and when days/enabled changes
  useEffect(() => {
    if (!enabled) return;
    fetchData();
  }, [enabled, fetchData]);

  // Auto-refresh when enabled
  useEffect(() => {
    if (!enabled) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    timerRef.current = setInterval(fetchData, REFRESH_INTERVAL_S * 1000);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, fetchData]);

  // Countdown ticker — updates every second
  useEffect(() => {
    if (!enabled || !lastFetchedAt) {
      return;
    }

    countdownRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - lastFetchedAt) / 1000);
      setNextRefreshIn(Math.max(0, REFRESH_INTERVAL_S - elapsed));
    }, 1000);

    return () => {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    };
  }, [enabled, lastFetchedAt]);

  return { data, isLoading, error, nextRefreshIn, refresh: fetchData };
}
