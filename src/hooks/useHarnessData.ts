import { useCallback, useEffect, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type {
  CycleSummary,
  FeatureList,
  FeatureStats,
  HarnessEvent,
  HarnessReport,
} from '@shared/types/harness';

const log = createLogger('useHarnessData');

interface UseHarnessDataReturn {
  featureList: FeatureList | null;
  featureStats: FeatureStats | null;
  cycleSummary: CycleSummary | null;
  reports: HarnessReport[];
  events: HarnessEvent[];
  isLoading: boolean;
  error: string | null;
  hasData: boolean;
  refresh: () => Promise<void>;
}

export function useHarnessData(sessionId: string | null): UseHarnessDataReturn {
  const [featureList, setFeatureList] = useState<FeatureList | null>(null);
  const [featureStats, setFeatureStats] = useState<FeatureStats | null>(null);
  const [cycleSummary, setCycleSummary] = useState<CycleSummary | null>(null);
  const [reports, setReports] = useState<HarnessReport[]>([]);
  const [events, setEvents] = useState<HarnessEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setError(null);

    try {
      // Fetch feature list and session-scoped reports in parallel
      const [listRes, sessionReportsRes] = await Promise.all([
        api.harness.featureListBySession(sessionId),
        api.harness.reportsBySession(sessionId),
      ]);

      // Process feature list
      if (listRes.ok) {
        const listData = (await listRes.json()) as { data: FeatureList };
        const list = listData.data;
        setFeatureList(list);

        // Fetch stats, events, summary, and feature-list-scoped reports in parallel
        // Events/summary endpoints may not exist yet, so catch individually
        const [statsRes, eventsRes, flReportsRes, summaryRes] = await Promise.all([
          api.harness.featureStats(list.id),
          api.harness.eventsByFeatureList(list.id).catch(() => null),
          api.harness.reportsByFeatureList(list.id).catch(() => null),
          api.harness.featureListSummary(list.id).catch(() => null),
        ]);

        if (statsRes.ok) {
          const statsData = (await statsRes.json()) as { data: FeatureStats };
          setFeatureStats(statsData.data);
        }

        if (eventsRes?.ok) {
          const eventsData = (await eventsRes.json()) as { data: HarnessEvent[] };
          setEvents(eventsData.data);
        } else {
          setEvents([]);
        }

        if (summaryRes?.ok) {
          const summaryData = (await summaryRes.json()) as { data: CycleSummary };
          setCycleSummary(summaryData.data);
        } else {
          setCycleSummary(null);
        }

        // Merge session reports with feature-list reports (dedup by id)
        const sessionReports: HarnessReport[] = sessionReportsRes.ok
          ? ((await sessionReportsRes.json()) as { data: HarnessReport[] }).data
          : [];
        const flReports: HarnessReport[] = flReportsRes?.ok
          ? ((await flReportsRes.json()) as { data: HarnessReport[] }).data
          : [];
        const reportMap = new Map<string, HarnessReport>();
        for (const r of sessionReports) reportMap.set(r.id, r);
        for (const r of flReports) reportMap.set(r.id, r);
        setReports(Array.from(reportMap.values()));
      } else if (listRes.status === 404) {
        setFeatureList(null);
        setFeatureStats(null);
        setCycleSummary(null);
        setEvents([]);

        // No feature list — use session reports only
        if (sessionReportsRes.ok) {
          const reportsData = (await sessionReportsRes.json()) as { data: HarnessReport[] };
          setReports(reportsData.data);
        } else {
          setReports([]);
        }
      } else {
        log.warn('failed to fetch feature list', { status: listRes.status });

        // Still show session reports
        if (sessionReportsRes.ok) {
          const reportsData = (await sessionReportsRes.json()) as { data: HarnessReport[] };
          setReports(reportsData.data);
        } else {
          setReports([]);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      log.error('failed to fetch harness data', { err });
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const hasData = featureList !== null || reports.length > 0;

  return {
    featureList,
    featureStats,
    cycleSummary,
    reports,
    events,
    isLoading,
    error,
    hasData,
    refresh: fetchData,
  };
}
