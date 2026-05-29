import { useCallback, useEffect, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type {
  CycleSummary,
  FeatureList,
  FeatureStats,
  HarnessDependency,
  HarnessEvent,
  HarnessMetrics,
  HarnessReport,
  HarnessSession,
} from '@shared/types/harness';

const log = createLogger('useHarnessData');

interface UseHarnessDataReturn {
  featureList: FeatureList | null;
  featureStats: FeatureStats | null;
  cycleSummary: CycleSummary | null;
  reports: HarnessReport[];
  events: HarnessEvent[];
  sessions: HarnessSession[];
  dependencies: HarnessDependency[];
  sessionMetrics: HarnessMetrics[];
  isLoading: boolean;
  error: string | null;
  hasData: boolean;
  refresh: () => Promise<void>;
}

export function useHarnessData(featureListId: string | null): UseHarnessDataReturn {
  const [featureList, setFeatureList] = useState<FeatureList | null>(null);
  const [featureStats, setFeatureStats] = useState<FeatureStats | null>(null);
  const [cycleSummary, setCycleSummary] = useState<CycleSummary | null>(null);
  const [reports, setReports] = useState<HarnessReport[]>([]);
  const [events, setEvents] = useState<HarnessEvent[]>([]);
  const [sessions, setSessions] = useState<HarnessSession[]>([]);
  const [dependencies, setDependencies] = useState<HarnessDependency[]>([]);
  const [sessionMetrics, setSessionMetrics] = useState<HarnessMetrics[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!featureListId) return;
    setIsLoading(true);
    setError(null);

    try {
      // Fetch feature list by ID
      const listRes = await api.harness.featureList(featureListId);

      if (listRes.ok) {
        const listData = (await listRes.json()) as { data: FeatureList };
        const list = listData.data;
        setFeatureList(list);

        // Fetch stats, events, reports, summary, and sessions in parallel
        const [statsRes, eventsRes, reportsRes, summaryRes, sessionsRes, depsRes, metricsRes] =
          await Promise.all([
            api.harness.featureStats(featureListId),
            api.harness.eventsByFeatureList(featureListId).catch(() => null),
            api.harness.reportsByFeatureList(featureListId).catch(() => null),
            api.harness.featureListSummary(featureListId).catch(() => null),
            api.harness.sessionsByFeatureList(featureListId).catch(() => null),
            api.harness.dependenciesByFeatureList(featureListId).catch(() => null),
            api.harness.metricsByFeatureList(featureListId).catch(() => null),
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

        if (reportsRes?.ok) {
          const reportsData = (await reportsRes.json()) as { data: HarnessReport[] };
          setReports(reportsData.data);
        } else {
          setReports([]);
        }

        if (sessionsRes?.ok) {
          const sessionsData = (await sessionsRes.json()) as { data: HarnessSession[] };
          setSessions(sessionsData.data);
        } else {
          setSessions([]);
        }

        if (depsRes?.ok) {
          const depsData = (await depsRes.json()) as { data: HarnessDependency[] };
          setDependencies(depsData.data);
        } else {
          setDependencies([]);
        }

        if (metricsRes?.ok) {
          const metricsData = (await metricsRes.json()) as { data: HarnessMetrics[] };
          setSessionMetrics(metricsData.data);
        } else {
          setSessionMetrics([]);
        }
      } else if (listRes.status === 404) {
        setFeatureList(null);
        setFeatureStats(null);
        setCycleSummary(null);
        setEvents([]);
        setReports([]);
        setSessions([]);
        setDependencies([]);
        setSessionMetrics([]);
      } else {
        log.warn('failed to fetch feature list', { status: listRes.status });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      log.error('failed to fetch harness data', { err });
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [featureListId]);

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
    sessions,
    dependencies,
    sessionMetrics,
    isLoading,
    error,
    hasData,
    refresh: fetchData,
  };
}
