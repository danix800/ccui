import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useContextEfficiency');

// ── Types ──────────────────────────────────────────────────────────────────

export interface TrendsTimeline {
  date: string;
  sessionCount: number;
  compactionCount: number;
  avgMessagesPerSegment: number;
  avgTurnsPerSegment: number;
  avgSegmentDurationSec: number;
  avgInputTokensPerTurn: number;
  avgOutputTokensPerTurn: number;
  cacheHitRate: number;
  avgPreTokens: number;
}

export interface DegradationSignal {
  metric: string;
  direction: 'up' | 'down';
  changePercent: number;
}

export interface TrendsSummary {
  totalSessions: number;
  totalCompactions: number;
  avgMessagesPerSegment: number;
  avgCacheHitRate: number;
  trend: 'improving' | 'stable' | 'degrading';
  degradationSignals?: DegradationSignal[];
}

export interface TrendsResponse {
  timeline: TrendsTimeline[];
  summary: TrendsSummary;
}

export interface SessionOverview {
  sessionId: string;
  projectPath: string;
  createdAt: string;
  compactionCount: number;
  totalTurns: number;
  avgMessagesPerSegment: number;
  avgInputTokensPerTurn: number;
  cacheHitRate: number;
  totalDurationSec: number;
}

export interface SessionsResponse {
  sessions: SessionOverview[];
}

export interface SegmentAttribution {
  fileReadTurns: number;
  fileReadTokens: number;
  agentCallTurns: number;
  agentCallTokens: number;
  otherTurns: number;
  otherTokens: number;
}

export interface SegmentTopTurn {
  turnIndex: number;
  inputTokens: number;
  outputTokens: number;
  hasFileRead: boolean;
  hasAgentCall: boolean;
  toolCallCount: number;
}

export interface SegmentDetail {
  segmentIndex: number;
  startTime: string;
  endTime: string;
  trigger: 'auto' | 'manual';
  preTokens: number | null;
  messageCount: number;
  turnCount: number;
  durationSec: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  cacheHitRate: number;
  attribution: SegmentAttribution;
  topTurns: SegmentTopTurn[];
}

export interface SegmentsResponse {
  segments: SegmentDetail[];
}

// ── Hook ───────────────────────────────────────────────────────────────────

const REFRESH_INTERVAL_S = 60;

export function useContextEfficiency(
  days: number,
  enabled: boolean
): {
  trends: TrendsResponse | null;
  sessions: SessionsResponse | null;
  isLoading: boolean;
  error: string | null;
  nextRefreshIn: number;
  refresh: () => Promise<void>;
  fetchSegments: (sessionId: string) => Promise<SegmentsResponse | null>;
} {
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [sessions, setSessions] = useState<SessionsResponse | null>(null);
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
      const [trendsRes, sessionsRes] = await Promise.all([
        authenticatedFetch(`/api/internal/context-efficiency/trends?days=${days}`),
        authenticatedFetch(`/api/internal/context-efficiency/sessions?days=${days}&limit=20`),
      ]);

      if (!trendsRes.ok || !sessionsRes.ok) {
        throw new Error(`HTTP ${trendsRes.status}/${sessionsRes.status}`);
      }

      const trendsJson = (await trendsRes.json()) as TrendsResponse;
      const sessionsJson = (await sessionsRes.json()) as SessionsResponse;

      setTrends(trendsJson);
      setSessions(sessionsJson);
      setLastFetchedAt(Date.now());
      setNextRefreshIn(REFRESH_INTERVAL_S);
      log.debug('Context efficiency data fetched', {
        days,
        compactions: trendsJson.summary.totalCompactions,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      log.error('Failed to fetch context efficiency data', { err: msg });
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  const fetchSegments = useCallback(async (sessionId: string): Promise<SegmentsResponse | null> => {
    try {
      const res = await authenticatedFetch(
        `/api/internal/context-efficiency/segments/${sessionId}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as SegmentsResponse;
    } catch (err) {
      log.error('Failed to fetch segments', { err, sessionId });
      return null;
    }
  }, []);

  // Fetch on mount and when days/enabled changes
  useEffect(() => {
    if (!enabled) return;
    fetchData();
  }, [enabled, fetchData]);

  // Auto-refresh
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

  // Countdown ticker
  useEffect(() => {
    if (!enabled || !lastFetchedAt) return;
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

  return {
    trends,
    sessions,
    isLoading,
    error,
    nextRefreshIn,
    refresh: fetchData,
    fetchSegments,
  };
}
