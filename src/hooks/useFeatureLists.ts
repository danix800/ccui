import { useCallback, useEffect, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { FeatureListSummary } from '@shared/types/harness';

const log = createLogger('useFeatureLists');

const POLL_INTERVAL_MS = 10_000;

interface UseFeatureListsOptions {
  status?: 'active' | 'completed';
}

interface UseFeatureListsReturn {
  featureLists: FeatureListSummary[];
  total: number;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useFeatureLists(options?: UseFeatureListsOptions): UseFeatureListsReturn {
  const [featureLists, setFeatureLists] = useState<FeatureListSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const statusFilter = options?.status;

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await api.harness.featureLists({ status: statusFilter });
      if (res.ok) {
        const json = (await res.json()) as {
          data: FeatureListSummary[];
          total: number;
        };
        setFeatureLists(json.data);
        setTotal(json.total);
      } else {
        log.warn('failed to fetch feature lists', { status: res.status });
        setError(`Failed to fetch (${res.status})`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      log.error('fetch feature lists error', { err });
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Auto-poll
  useEffect(() => {
    const id = setInterval(() => {
      fetchData();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [fetchData]);

  return { featureLists, total, loading, error, refresh: fetchData };
}
