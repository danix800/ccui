import { useCallback, useEffect, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { FeatureList, FeatureStats, HarnessEvent, HarnessReport } from '@shared/types/harness';

const log = createLogger('useHarnessData');

interface UseHarnessDataReturn {
  featureList: FeatureList | null;
  featureStats: FeatureStats | null;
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
  const [reports, setReports] = useState<HarnessReport[]>([]);
  const [events, setEvents] = useState<HarnessEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setError(null);

    try {
      // Fetch feature list and reports in parallel
      const [listRes, reportsRes] = await Promise.all([
        api.harness.featureListBySession(sessionId),
        api.harness.reportsBySession(sessionId),
      ]);

      // Process feature list
      if (listRes.ok) {
        const listData = (await listRes.json()) as { data: FeatureList };
        const list = listData.data;
        setFeatureList(list);

        // Fetch stats and events for this feature list
        // Events endpoint may not exist yet (P1-P3 dependency), so catch individually
        const [statsRes, eventsRes] = await Promise.all([
          api.harness.featureStats(list.id),
          api.harness.eventsByFeatureList(list.id).catch(() => null),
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
      } else if (listRes.status === 404) {
        setFeatureList(null);
        setFeatureStats(null);
        setEvents([]);
      } else {
        log.warn('failed to fetch feature list', { status: listRes.status });
      }

      // Process reports
      if (reportsRes.ok) {
        const reportsData = (await reportsRes.json()) as { data: HarnessReport[] };
        setReports(reportsData.data);
      } else {
        setReports([]);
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
    reports,
    events,
    isLoading,
    error,
    hasData,
    refresh: fetchData,
  };
}
