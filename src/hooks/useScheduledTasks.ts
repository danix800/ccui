import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useScheduledTasks');

export interface ScheduledTask {
  id: string;
  cron: string;
  cronHuman: string;
  prompt: string;
  promptPreview: string;
  recurring: boolean;
  durable: boolean;
  createdAt: string | null;
  lastFiredAt: string | null;
  sessionId: string | null;
  sessionActive: boolean;
  nextFireTime: string | null;
}

interface UseScheduledTasksReturn {
  tasks: ScheduledTask[];
  loading: boolean;
  refresh: () => Promise<void>;
}

export function useScheduledTasks(projectPath: string | null | undefined): UseScheduledTasksReturn {
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchTasks = useCallback(async () => {
    if (!projectPath) {
      setTasks([]);
      return;
    }
    setLoading(true);
    try {
      const resp = await authenticatedFetch(
        `/api/internal/scheduled-tasks?projectPath=${encodeURIComponent(projectPath)}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { tasks: ScheduledTask[] };
        setTasks(data.tasks ?? []);
      } else {
        log.warn('Failed to fetch scheduled tasks', { status: resp.status });
        setTasks([]);
      }
    } catch (err) {
      log.error('Error fetching scheduled tasks', { err });
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [projectPath]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  // Refresh every 60 seconds while mounted
  useEffect(() => {
    if (!projectPath) return;
    const interval = setInterval(() => void fetchTasks(), 60_000);
    return () => clearInterval(interval);
  }, [projectPath, fetchTasks]);

  // Auto-refresh when the earliest nextFireTime passes, so "now" resolves quickly
  const refreshScheduledRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (refreshScheduledRef.current) {
      clearTimeout(refreshScheduledRef.current);
      refreshScheduledRef.current = null;
    }

    const earliest = tasks.reduce<number | null>((acc, t) => {
      if (!t.nextFireTime) return acc;
      const ms = new Date(t.nextFireTime).getTime();
      if (isNaN(ms)) return acc;
      return acc === null ? ms : Math.min(acc, ms);
    }, null);

    if (earliest === null) return;

    const delayMs = earliest - Date.now() + 2_000; // 2s grace
    if (delayMs <= 0) {
      // Already past — refresh soon
      refreshScheduledRef.current = setTimeout(() => void fetchTasks(), 2_000);
    } else if (delayMs < 60_000) {
      // Will fire within the regular interval — schedule a precise refresh
      refreshScheduledRef.current = setTimeout(() => void fetchTasks(), delayMs);
    }

    return () => {
      if (refreshScheduledRef.current) clearTimeout(refreshScheduledRef.current);
    };
  }, [tasks, fetchTasks]);

  return { tasks, loading, refresh: fetchTasks };
}
