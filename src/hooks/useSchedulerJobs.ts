import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useSchedulerJobs');

const SCHEDULER_JOBS_CHANGED = 'scheduler-jobs-changed';

export interface SchedulerJob {
  id: string;
  name: string;
  project_path: string;
  prompt: string;
  schedule_type: 'cron' | 'one_shot';
  cron_expr: string | null;
  cron_human: string | null;
  next_fire_time: string | null;
  execution_mode: 'new_session' | 'sticky_session' | 'target_session';
  target_session_id: string | null;
  target_session_summary?: string;
  model: string;
  permission_mode: string;
  status: 'active' | 'paused' | 'completed';
  paused_reason: 'manual' | 'consecutive_failures' | null;
  last_resumed_at: string;
  last_run_status: 'running' | 'completed' | 'failed' | 'skipped' | null;
  last_run_at: string | null;
  last_run_error: string | null;
  skip_if_running: boolean;
  expires_at: string | null;
  max_runs: number | null;
  run_count: number;
  created_at: string;
  updated_at: string;
}

export interface JobRun {
  id: string;
  job_id: string;
  fired_at: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  session_id: string | null;
  error: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface UseSchedulerJobsReturn {
  jobs: SchedulerJob[];
  loading: boolean;
  refresh: () => Promise<void>;
  pauseJob: (jobId: string) => Promise<void>;
  resumeJob: (jobId: string) => Promise<void>;
  triggerJob: (jobId: string) => Promise<void>;
  deleteJob: (jobId: string) => Promise<void>;
  getJobRuns: (jobId: string, limit?: number) => Promise<JobRun[]>;
}

export function useSchedulerJobs(): UseSchedulerJobsReturn {
  const [jobs, setJobs] = useState<SchedulerJob[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await authenticatedFetch('/api/internal/scheduler/jobs');
      if (resp.ok) {
        const data = (await resp.json()) as { jobs: SchedulerJob[] };
        setJobs(data.jobs ?? []);
      } else {
        log.warn('Failed to fetch scheduler jobs', { status: resp.status });
      }
    } catch (err) {
      log.error('Error fetching scheduler jobs', { err });
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch
  useEffect(() => {
    void fetchJobs();
  }, [fetchJobs]);

  // Poll every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => void fetchJobs(), 30_000);
    return () => clearInterval(interval);
  }, [fetchJobs]);

  // Cross-instance sync: other hook instances broadcast changes
  useEffect(() => {
    const handler = () => void fetchJobs();
    window.addEventListener(SCHEDULER_JOBS_CHANGED, handler);
    return () => window.removeEventListener(SCHEDULER_JOBS_CHANGED, handler);
  }, [fetchJobs]);

  // Smart refresh: schedule precise refresh when nearest next_fire_time is about to pass
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }

    const earliest = jobs.reduce<number | null>((acc, j) => {
      if (!j.next_fire_time || j.status !== 'active') return acc;
      const ms = new Date(j.next_fire_time).getTime();
      if (isNaN(ms)) return acc;
      return acc === null ? ms : Math.min(acc, ms);
    }, null);

    if (earliest === null) return;

    const delayMs = earliest - Date.now() + 2_000; // 2s grace
    if (delayMs <= 0) {
      refreshTimerRef.current = setTimeout(() => void fetchJobs(), 2_000);
    } else if (delayMs < 30_000) {
      refreshTimerRef.current = setTimeout(() => void fetchJobs(), delayMs);
    }

    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, [jobs, fetchJobs]);

  // Action helpers — fetch then broadcast so other hook instances sync immediately
  const fetchAndBroadcast = useCallback(async () => {
    await fetchJobs();
    window.dispatchEvent(new Event(SCHEDULER_JOBS_CHANGED));
  }, [fetchJobs]);

  const pauseJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}/pause`, { method: 'POST' });
      await fetchAndBroadcast();
    },
    [fetchAndBroadcast]
  );

  const resumeJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}/resume`, { method: 'POST' });
      await fetchAndBroadcast();
    },
    [fetchAndBroadcast]
  );

  const triggerJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}/trigger`, {
        method: 'POST',
      });
      await fetchAndBroadcast();
    },
    [fetchAndBroadcast]
  );

  const deleteJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}`, { method: 'DELETE' });
      await fetchAndBroadcast();
    },
    [fetchAndBroadcast]
  );

  const getJobRuns = useCallback(async (jobId: string, limit = 10): Promise<JobRun[]> => {
    try {
      const resp = await authenticatedFetch(
        `/api/internal/scheduler/jobs/${jobId}/runs?limit=${limit}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { runs: JobRun[] };
        return data.runs ?? [];
      }
    } catch (err) {
      log.error('Error fetching job runs', { err, jobId });
    }
    return [];
  }, []);

  return {
    jobs,
    loading,
    refresh: fetchJobs,
    pauseJob,
    resumeJob,
    triggerJob,
    deleteJob,
    getJobRuns,
  };
}
