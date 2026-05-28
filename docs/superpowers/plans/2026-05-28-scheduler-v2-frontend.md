# Scheduler V2 Frontend UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a floating panel UI for viewing/managing CCUI scheduler jobs, project list indicators, FAB entry button, and automatic job_runs cleanup.

**Architecture:** Frontend follows existing FloatingHarness pattern (draggable/resizable panel). New `useSchedulerJobs` hook fetches from V1 REST API. Backend adds `cron_human` computed field to API responses and 30-day job_runs cleanup in SchedulerService tick.

**Tech Stack:** React 18, TailwindCSS, lucide-react icons, i18next, authenticatedFetch, better-sqlite3

---

## File Map

| Action | File                                                         | Responsibility                                                |
| ------ | ------------------------------------------------------------ | ------------------------------------------------------------- |
| Create | `src/hooks/useSchedulerJobs.ts`                              | Data hook: fetch jobs, poll 30s, action methods               |
| Create | `src/components/FloatingScheduler.tsx`                       | Floating panel with job list, filters, run history            |
| Modify | `src/features/chat/components/ChatInterface.tsx`             | Add showScheduler state, FAB button, render FloatingScheduler |
| Modify | `src/components/sidebar/components/DesktopProjectHeader.tsx` | Add scheduler indicator icon                                  |
| Modify | `server/database/scheduler.ts`                               | Add `cron_human` to listJobs/getJob responses                 |
| Modify | `server/services/scheduler.ts`                               | Add job_runs cleanup logic in tick                            |
| Modify | `src/i18n/locales/en/chat.json`                              | Add `fab.scheduler` and `scheduler.*` keys                    |
| Modify | `src/i18n/locales/zh-CN/chat.json`                           | Add `fab.scheduler` and `scheduler.*` keys                    |

---

### Task 1: Backend — Add `cron_human` to API responses + job_runs cleanup

**Files:**

- Modify: `server/database/scheduler.ts`
- Modify: `server/services/scheduler.ts`

- [ ] **Step 1: Add `cron_human` to ScheduledJob interface and query results**

In `server/database/scheduler.ts`, add a helper that enriches a raw DB row with the computed `cron_human` field. The DB doesn't store this — it's computed at read time.

```typescript
// Add import at top of server/database/scheduler.ts
import { cronToHuman } from '@server/utils/cron';

// Add after the ScheduledJob interface (around line 36):
export interface ScheduledJobWithHuman extends ScheduledJob {
  cron_human: string | null;
}

function enrichJob(job: ScheduledJob): ScheduledJobWithHuman {
  return {
    ...job,
    cron_human: job.cron_expr ? cronToHuman(job.cron_expr) : null,
  };
}
```

- [ ] **Step 2: Update `getJob` and `listJobs` to return enriched type**

```typescript
// Replace existing getJob (around line 125):
export function getJob(id: string): ScheduledJobWithHuman | null {
  const row = db.prepare('SELECT * FROM scheduled_jobs WHERE id = ?').get(id) as
    | ScheduledJob
    | undefined;
  return row ? enrichJob(row) : null;
}

// Replace existing listJobs (around line 129):
export function listJobs(projectPath?: string): ScheduledJobWithHuman[] {
  const rows = projectPath
    ? (db
        .prepare('SELECT * FROM scheduled_jobs WHERE project_path = ? ORDER BY created_at DESC')
        .all(projectPath) as ScheduledJob[])
    : (db.prepare('SELECT * FROM scheduled_jobs ORDER BY created_at DESC').all() as ScheduledJob[]);
  return rows.map(enrichJob);
}
```

- [ ] **Step 3: Add `deleteOldRuns` function to `server/database/scheduler.ts`**

```typescript
// Add at the end of server/database/scheduler.ts:
export function deleteOldRuns(retentionDays: number): number {
  const result = db
    .prepare(
      `DELETE FROM job_runs
       WHERE completed_at IS NOT NULL
         AND completed_at < datetime('now', '-' || ? || ' days')`
    )
    .run(retentionDays);
  return (result as { changes: number }).changes;
}
```

- [ ] **Step 4: Add cleanup logic to SchedulerService**

In `server/services/scheduler.ts`, add cleanup after the `import` block and inside the class:

```typescript
// Add import at top:
import { deleteOldRuns } from '@server/database/scheduler';
// (deleteOldRuns is a new export, add it to the existing import block)

// Add these fields inside the SchedulerService class (after the existing fields):
  private lastCleanupAt = 0;
  private readonly CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
  private readonly RETENTION_DAYS = parseInt(process.env.SCHEDULER_RETENTION_DAYS || '30', 10);

// Add this method to the class:
  private cleanupOldRuns(): void {
    try {
      const deleted = deleteOldRuns(this.RETENTION_DAYS);
      if (deleted > 0) {
        log.info('cleaned up old job runs', { deleted, retentionDays: this.RETENTION_DAYS });
      }
    } catch (err) {
      log.error('failed to cleanup old job runs', { err });
    }
  }

// Add at the END of the tick() method, inside the try block, after the for loop:
      // Low-frequency cleanup: once every 24 hours
      if (Date.now() - this.lastCleanupAt > this.CLEANUP_INTERVAL_MS) {
        this.cleanupOldRuns();
        this.lastCleanupAt = Date.now();
      }
```

- [ ] **Step 5: Run checks**

Run: `npm run check`
Expected: All typecheck + lint + format pass.

- [ ] **Step 6: Commit**

```bash
git add server/database/scheduler.ts server/services/scheduler.ts
git commit -m "feat: add cron_human to scheduler API and job_runs cleanup"
```

---

### Task 2: i18n — Add translation keys

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/zh-CN/chat.json`

- [ ] **Step 1: Add English translation keys**

In `src/i18n/locales/en/chat.json`, add `"scheduler"` key to `"fab"` section and a new `"scheduler"` section:

Inside the `"fab"` object (after `"harness": "Tasks"`):

```json
    "harness": "Tasks",
    "scheduler": "Scheduler"
```

Add a new top-level `"scheduler"` section (after the `"harness"` section):

```json
  "scheduler": {
    "title": "Scheduled Jobs",
    "empty": "No scheduled jobs",
    "filterAll": "All",
    "filterActive": "Active",
    "filterPaused": "Paused",
    "filterCompleted": "Completed",
    "projectAll": "All projects",
    "nextFire": "Next",
    "runs": "runs",
    "noLimit": "unlimited",
    "pause": "Pause",
    "resume": "Resume",
    "trigger": "Trigger",
    "delete": "Delete",
    "deleteConfirm": "Delete this scheduled job? This cannot be undone.",
    "cron": "cron",
    "oneShot": "one-shot",
    "newSession": "new session",
    "stickySession": "sticky",
    "targetSession": "target",
    "history": "History",
    "historyEmpty": "No runs yet",
    "completed": "Completed",
    "failed": "Failed",
    "skipped": "Skipped",
    "running": "Running",
    "minimized": "minimized"
  }
```

- [ ] **Step 2: Add Chinese translation keys**

In `src/i18n/locales/zh-CN/chat.json`, same structure:

Inside the `"fab"` object (after `"harness": "任务"`):

```json
    "harness": "任务",
    "scheduler": "调度"
```

Add new top-level `"scheduler"` section:

```json
  "scheduler": {
    "title": "调度任务",
    "empty": "暂无调度任务",
    "filterAll": "全部",
    "filterActive": "活跃",
    "filterPaused": "已暂停",
    "filterCompleted": "已完成",
    "projectAll": "全部项目",
    "nextFire": "下次",
    "runs": "次",
    "noLimit": "无限",
    "pause": "暂停",
    "resume": "恢复",
    "trigger": "触发",
    "delete": "删除",
    "deleteConfirm": "删除此调度任务？此操作不可撤销。",
    "cron": "定时",
    "oneShot": "一次性",
    "newSession": "新会话",
    "stickySession": "复用会话",
    "targetSession": "指定会话",
    "history": "执行历史",
    "historyEmpty": "暂无执行记录",
    "completed": "已完成",
    "failed": "失败",
    "skipped": "已跳过",
    "running": "运行中",
    "minimized": "已最小化"
  }
```

- [ ] **Step 3: Run checks**

Run: `npm run check`
Expected: Pass

- [ ] **Step 4: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: add scheduler i18n translation keys"
```

---

### Task 3: Frontend hook — `useSchedulerJobs`

**Files:**

- Create: `src/hooks/useSchedulerJobs.ts`

- [ ] **Step 1: Create the hook**

```typescript
// src/hooks/useSchedulerJobs.ts
import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useSchedulerJobs');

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
  model: string;
  permission_mode: string;
  status: 'active' | 'paused' | 'completed';
  skip_if_running: number;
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

  // Action helpers
  const pauseJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}/pause`, { method: 'POST' });
      await fetchJobs();
    },
    [fetchJobs]
  );

  const resumeJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}/resume`, { method: 'POST' });
      await fetchJobs();
    },
    [fetchJobs]
  );

  const triggerJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}/trigger`, {
        method: 'POST',
      });
      await fetchJobs();
    },
    [fetchJobs]
  );

  const deleteJob = useCallback(
    async (jobId: string) => {
      await authenticatedFetch(`/api/internal/scheduler/jobs/${jobId}`, { method: 'DELETE' });
      await fetchJobs();
    },
    [fetchJobs]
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
```

- [ ] **Step 2: Run checks**

Run: `npm run check`
Expected: Pass

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useSchedulerJobs.ts
git commit -m "feat: add useSchedulerJobs data hook"
```

---

### Task 4: FloatingScheduler panel

**Files:**

- Create: `src/components/FloatingScheduler.tsx`

- [ ] **Step 1: Create the complete FloatingScheduler component**

This is the main component. It follows the FloatingHarness pattern: draggable window, title bar, filters, job list with expandable run history.

```typescript
// src/components/FloatingScheduler.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { CalendarClock, ChevronDown, ChevronRight, Pause, Play, Trash2, Zap } from 'lucide-react';

import { useDraggable } from '@/hooks/useDraggable';
import { useResizable } from '@/hooks/useResizable';
import { useSchedulerJobs } from '@/hooks/useSchedulerJobs';
import { createLogger } from '@/utils/logger';
import { bringToFront } from '@/utils/windowZIndex';

import type { JobRun, SchedulerJob } from '@/hooks/useSchedulerJobs';

const log = createLogger('FloatingScheduler');

type StatusFilter = 'all' | 'active' | 'paused' | 'completed';

interface FloatingSchedulerProps {
  visible: boolean;
  onClose: () => void;
  onNavigateToSession?: (sessionId: string) => void;
  initialProjectFilter?: string | null;
}

// ── Helpers ──────────────────────────────────────────────────

function formatCountdown(isoTime: string | null): string {
  if (!isoTime) return '—';
  const diff = new Date(isoTime).getTime() - Date.now();
  if (diff <= 0) return 'now';
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${mins % 60}m`;
  return `${mins}m`;
}

function formatDuration(start: string, end: string | null): string {
  if (!end) return '…';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 0) return '—';
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

function projectName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

const statusDot: Record<string, string> = {
  active: 'bg-green-500',
  paused: 'bg-yellow-500',
  completed: 'bg-gray-400',
};

const runStatusIcon: Record<string, { icon: string; color: string }> = {
  completed: { icon: '✓', color: 'text-green-500' },
  failed: { icon: '✗', color: 'text-red-500' },
  skipped: { icon: '⊘', color: 'text-gray-400' },
  running: { icon: '◎', color: 'text-blue-500 animate-pulse' },
};

// ── JobRunsHistory ──────────────────────────────────────────

function JobRunsHistory({
  jobId,
  getJobRuns,
  onNavigateToSession,
  t,
}: {
  jobId: string;
  getJobRuns: (id: string, limit?: number) => Promise<JobRun[]>;
  onNavigateToSession?: (sid: string) => void;
  t: (key: string, fallback?: string) => string;
}) {
  const [runs, setRuns] = useState<JobRun[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void getJobRuns(jobId, 10).then((r) => {
      setRuns(r);
      setLoaded(true);
    });
  }, [jobId, getJobRuns]);

  if (!loaded) {
    return <div className="px-3 py-2 text-xs text-gray-400">Loading…</div>;
  }

  if (runs.length === 0) {
    return (
      <div className="px-3 py-2 text-xs text-gray-400">
        {t('scheduler.historyEmpty', 'No runs yet')}
      </div>
    );
  }

  return (
    <div className="border-t border-gray-100 dark:border-gray-800">
      {runs.map((run) => {
        const s = runStatusIcon[run.status] ?? runStatusIcon.completed;
        return (
          <div
            key={run.id}
            className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-gray-50 dark:border-gray-800 last:border-0"
          >
            <span className={`font-mono ${s.color}`}>{s.icon}</span>
            <span className="text-gray-500 dark:text-gray-400 font-mono w-12 shrink-0">
              {new Date(run.fired_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
            <span className="text-gray-600 dark:text-gray-300 capitalize w-16 shrink-0">
              {t(`scheduler.${run.status}`, run.status)}
            </span>
            {run.session_id ? (
              <button
                onClick={() => onNavigateToSession?.(run.session_id!)}
                className="text-blue-500 hover:underline truncate max-w-[120px]"
                title={run.session_id}
              >
                {run.session_id.slice(0, 12)}…
              </button>
            ) : (
              <span className="text-gray-400">—</span>
            )}
            <span className="text-gray-400 ml-auto shrink-0">
              {formatDuration(run.fired_at, run.completed_at)}
            </span>
            {run.error && (
              <span className="text-red-400 truncate max-w-[150px]" title={run.error}>
                {run.error}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── SchedulerJobRow ─────────────────────────────────────────

function SchedulerJobRow({
  job,
  onPause,
  onResume,
  onTrigger,
  onDelete,
  getJobRuns,
  onNavigateToSession,
  t,
}: {
  job: SchedulerJob;
  onPause: () => void;
  onResume: () => void;
  onTrigger: () => void;
  onDelete: () => void;
  getJobRuns: (id: string, limit?: number) => Promise<JobRun[]>;
  onNavigateToSession?: (sid: string) => void;
  t: (key: string, fallback?: string) => string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [countdown, setCountdown] = useState(() => formatCountdown(job.next_fire_time));

  // Live countdown
  useEffect(() => {
    if (job.status !== 'active' || !job.next_fire_time) return;
    const timer = setInterval(() => setCountdown(formatCountdown(job.next_fire_time)), 1000);
    return () => clearInterval(timer);
  }, [job.next_fire_time, job.status]);

  const modeLabel =
    job.execution_mode === 'new_session'
      ? t('scheduler.newSession', 'new session')
      : job.execution_mode === 'sticky_session'
        ? t('scheduler.stickySession', 'sticky')
        : t('scheduler.targetSession', 'target');

  const runsText =
    job.max_runs != null
      ? `${job.run_count}/${job.max_runs}`
      : `${job.run_count} ${t('scheduler.runs', 'runs')}`;

  return (
    <div className="border-b border-gray-100 dark:border-gray-800 last:border-0">
      {/* Main row */}
      <div className="px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot[job.status] ?? 'bg-gray-400'}`} />
          <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate flex-1">
            {job.name}
          </span>
          <span className="text-[10px] text-gray-400 shrink-0">{projectName(job.project_path)}</span>
        </div>

        <div className="mt-1 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
          <span>
            {job.schedule_type === 'cron'
              ? `${t('scheduler.cron', 'cron')}: ${job.cron_human ?? job.cron_expr}`
              : `${t('scheduler.oneShot', 'one-shot')}: ${job.next_fire_time ? new Date(job.next_fire_time).toLocaleString() : '—'}`}
          </span>
          {job.status === 'active' && (
            <>
              <span>
                {t('scheduler.nextFire', 'Next')}: {countdown}
              </span>
            </>
          )}
          {job.status === 'completed' && (
            <span>{t('scheduler.completed', 'Completed')}</span>
          )}
        </div>

        <div className="mt-1 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
          <span>{runsText}</span>
          <span>{modeLabel}</span>
          {job.model !== 'claude-sonnet-4-6' && <span>{job.model}</span>}
        </div>

        {/* Actions */}
        <div className="mt-2 flex items-center gap-1.5">
          {job.status === 'active' && (
            <button
              onClick={onPause}
              className="flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300"
            >
              <Pause className="w-3 h-3" />
              {t('scheduler.pause', 'Pause')}
            </button>
          )}
          {job.status === 'paused' && (
            <button
              onClick={onResume}
              className="flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300"
            >
              <Play className="w-3 h-3" />
              {t('scheduler.resume', 'Resume')}
            </button>
          )}
          <button
            onClick={onTrigger}
            className="flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300"
          >
            <Zap className="w-3 h-3" />
            {t('scheduler.trigger', 'Trigger')}
          </button>
          <button
            onClick={() => {
              if (window.confirm(t('scheduler.deleteConfirm', 'Delete this scheduled job?'))) {
                onDelete();
              }
            }}
            className="flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-gray-100 dark:bg-gray-700 hover:bg-red-100 dark:hover:bg-red-900/30 text-gray-600 dark:text-gray-300 hover:text-red-600 dark:hover:text-red-400"
          >
            <Trash2 className="w-3 h-3" />
            {t('scheduler.delete', 'Delete')}
          </button>

          <button
            onClick={() => setExpanded((v) => !v)}
            className="ml-auto flex items-center gap-1 px-2 py-0.5 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            {t('scheduler.history', 'History')}
          </button>
        </div>
      </div>

      {/* Expanded history */}
      {expanded && (
        <JobRunsHistory
          jobId={job.id}
          getJobRuns={getJobRuns}
          onNavigateToSession={onNavigateToSession}
          t={t}
        />
      )}
    </div>
  );
}

// ── FloatingScheduler ───────────────────────────────────────

const FloatingScheduler: React.FC<FloatingSchedulerProps> = ({
  onClose,
  visible = true,
  onNavigateToSession,
  initialProjectFilter = null,
}) => {
  const { t } = useTranslation('chat');
  const { jobs, loading, pauseJob, resumeJob, triggerJob, deleteJob, getJobRuns } =
    useSchedulerJobs();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [projectFilter, setProjectFilter] = useState<string | null>(initialProjectFilter);

  const [isMinimized, setIsMinimized] = useState(
    () => localStorage.getItem('floatingSchedulerMinimized') === 'true'
  );
  const [isMaximized, setIsMaximized] = useState(
    () => localStorage.getItem('floatingSchedulerMaximized') === 'true'
  );
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: { x: number; y: number };
    size: { width: number; height: number };
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());

  useEffect(() => {
    localStorage.setItem('floatingSchedulerMinimized', String(isMinimized));
  }, [isMinimized]);
  useEffect(() => {
    localStorage.setItem('floatingSchedulerMaximized', String(isMaximized));
  }, [isMaximized]);

  // Update project filter when triggered from sidebar
  useEffect(() => {
    if (initialProjectFilter) setProjectFilter(initialProjectFilter);
  }, [initialProjectFilter]);

  const { position, handleMouseDown: handleDragMouseDown } = useDraggable({
    storageKey: 'floatingSchedulerPos',
    defaultPosition: { x: window.innerWidth - 500, y: 100 },
  });

  const {
    size,
    resizeHandles,
  } = useResizable({
    storageKey: 'floatingSchedulerSize',
    defaultSize: { width: 440, height: 520 },
    minSize: { width: 360, height: 300 },
  });

  // Filter jobs
  const filteredJobs = useMemo(() => {
    let result = jobs;
    if (statusFilter !== 'all') {
      result = result.filter((j) => j.status === statusFilter);
    }
    if (projectFilter) {
      result = result.filter((j) => j.project_path === projectFilter);
    }
    return result;
  }, [jobs, statusFilter, projectFilter]);

  // Unique project paths for filter dropdown
  const projectPaths = useMemo(() => {
    const set = new Set(jobs.map((j) => j.project_path));
    return Array.from(set).sort();
  }, [jobs]);

  const activeCount = jobs.filter((j) => j.status === 'active').length;

  const handleMaximizeToggle = useCallback(() => {
    if (isMaximized) {
      setIsMaximized(false);
    } else {
      setBeforeMaximize({ position, size });
      setIsMaximized(true);
    }
  }, [isMaximized, position, size]);

  if (!visible) return null;

  const panelStyle = isMaximized
    ? { top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : { top: position.y, left: position.x, width: size.width, height: size.height, zIndex };

  return (
    <div
      className="fixed flex flex-col bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl overflow-hidden"
      style={panelStyle}
      onMouseDown={() => setZIndex(bringToFront())}
    >
      {/* Title bar */}
      <div
        className="flex items-center gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 cursor-move select-none shrink-0"
        onMouseDown={handleDragMouseDown}
        onDoubleClick={handleMaximizeToggle}
      >
        <CalendarClock className="w-4 h-4 text-gray-500 dark:text-gray-400" />
        <span className="text-sm font-medium text-gray-700 dark:text-gray-200 flex-1">
          {t('scheduler.title', 'Scheduled Jobs')}
        </span>
        {activeCount > 0 && (
          <span className="px-1.5 py-0.5 text-[10px] font-medium bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded">
            {activeCount} active
          </span>
        )}
        {/* Window controls */}
        <div className="flex items-center gap-1 ml-2">
          <button
            onClick={() => setIsMinimized((v) => !v)}
            className="w-3 h-3 rounded-full bg-yellow-400 hover:bg-yellow-500"
            title="Minimize"
          />
          <button
            onClick={handleMaximizeToggle}
            className="w-3 h-3 rounded-full bg-green-400 hover:bg-green-500"
            title="Maximize"
          />
          <button
            onClick={onClose}
            className="w-3 h-3 rounded-full bg-red-400 hover:bg-red-500"
            title="Close"
          />
        </div>
      </div>

      {/* Content */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {/* Filter bar */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-100 dark:border-gray-800 shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="text-xs bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded px-2 py-1 text-gray-600 dark:text-gray-300"
            >
              <option value="all">{t('scheduler.filterAll', 'All')}</option>
              <option value="active">{t('scheduler.filterActive', 'Active')}</option>
              <option value="paused">{t('scheduler.filterPaused', 'Paused')}</option>
              <option value="completed">{t('scheduler.filterCompleted', 'Completed')}</option>
            </select>
            <select
              value={projectFilter ?? ''}
              onChange={(e) => setProjectFilter(e.target.value || null)}
              className="text-xs bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded px-2 py-1 text-gray-600 dark:text-gray-300 max-w-[200px] truncate"
            >
              <option value="">{t('scheduler.projectAll', 'All projects')}</option>
              {projectPaths.map((p) => (
                <option key={p} value={p}>
                  {projectName(p)}
                </option>
              ))}
            </select>
            {loading && (
              <span className="text-[10px] text-gray-400 ml-auto">loading…</span>
            )}
          </div>

          {/* Job list */}
          <div className="flex-1 overflow-y-auto">
            {filteredJobs.length === 0 ? (
              <div className="flex items-center justify-center h-full text-sm text-gray-400">
                {t('scheduler.empty', 'No scheduled jobs')}
              </div>
            ) : (
              filteredJobs.map((job) => (
                <SchedulerJobRow
                  key={job.id}
                  job={job}
                  onPause={() => void pauseJob(job.id)}
                  onResume={() => void resumeJob(job.id)}
                  onTrigger={() => void triggerJob(job.id)}
                  onDelete={() => void deleteJob(job.id)}
                  getJobRuns={getJobRuns}
                  onNavigateToSession={onNavigateToSession}
                  t={t}
                />
              ))
            )}
          </div>
        </div>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('scheduler.title', 'Scheduled Jobs')} — {t('scheduler.minimized', 'minimized')}
        </div>
      )}

      {/* Resize handles */}
      {!isMaximized && resizeHandles}
    </div>
  );
};

export default FloatingScheduler;
```

- [ ] **Step 2: Run checks**

Run: `npm run check`
Expected: Pass

- [ ] **Step 3: Commit**

```bash
git add src/components/FloatingScheduler.tsx
git commit -m "feat: add FloatingScheduler panel component"
```

---

### Task 5: ChatInterface — FAB button + state + render

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

- [ ] **Step 1: Add import for FloatingScheduler**

At the top of `ChatInterface.tsx`, add import near the other floating panel imports:

```typescript
import FloatingScheduler from '@/components/FloatingScheduler';
```

Also import the icon:

```typescript
import { CalendarClock } from 'lucide-react';
```

- [ ] **Step 2: Add showScheduler state + localStorage + event listener**

Add after the `showHarness` state block (around line 522):

```typescript
const [showScheduler, setShowScheduler] = useState(
  () => localStorage.getItem('showScheduler') === 'true'
);
const [schedulerProjectFilter, setSchedulerProjectFilter] = useState<string | null>(null);
useEffect(() => {
  localStorage.setItem('showScheduler', String(showScheduler));
}, [showScheduler]);
useEffect(() => {
  const onToggleScheduler = (e: Event) => {
    const detail = (e as CustomEvent<{ projectPath?: string }>).detail;
    setShowScheduler(true);
    if (detail?.projectPath) {
      setSchedulerProjectFilter(detail.projectPath);
    }
  };
  window.addEventListener('toggle-scheduler', onToggleScheduler);
  return () => window.removeEventListener('toggle-scheduler', onToggleScheduler);
}, []);
```

- [ ] **Step 3: Add FAB button**

After the Harness FAB button (after line 2280, the closing `</button>` of the harness button), add:

```tsx
{
  /* Scheduler */
}
<button
  onClick={() => setShowScheduler((v) => !v)}
  className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
    showScheduler
      ? 'bg-blue-500 border-blue-500 text-white'
      : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
  }`}
  title="Toggle scheduler panel"
>
  <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
    {t('fab.scheduler', 'Scheduler')}
  </span>
  <CalendarClock className="w-4 h-4 flex-shrink-0" />
</button>;
```

- [ ] **Step 4: Add FloatingScheduler rendering**

After the FloatingHarness rendering block (after line 2416), add:

```tsx
{
  /* Floating Scheduler */
}
{
  showScheduler && (
    <FloatingScheduler
      visible={showScheduler}
      onClose={() => setShowScheduler(false)}
      onNavigateToSession={(sid) => onNavigateToSession('', sid)}
      initialProjectFilter={schedulerProjectFilter}
    />
  );
}
```

- [ ] **Step 5: Run checks**

Run: `npm run check`
Expected: Pass

- [ ] **Step 6: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat: add scheduler FAB button and FloatingScheduler rendering"
```

---

### Task 6: Project list indicator

**Files:**

- Modify: `src/components/sidebar/components/DesktopProjectHeader.tsx`

- [ ] **Step 1: Add scheduler indicator to DesktopProjectHeader**

Add imports at the top of `DesktopProjectHeader.tsx`:

```typescript
import { CalendarClock } from 'lucide-react';
import { useSchedulerJobs } from '@/hooks/useSchedulerJobs';
```

Inside the component, after the existing `useScheduledTasks` hook call (around line 73), add:

```typescript
const { jobs: schedulerJobs } = useSchedulerJobs();
const projectSchedulerJobs = schedulerJobs.filter(
  (j) => j.project_path === project.path && j.status === 'active'
);
```

In the JSX, right after the `ScheduledTasksPopover` rendering (after line 206), add:

```tsx
{
  projectSchedulerJobs.length > 0 && (
    <div
      className="w-6 h-6 flex items-center justify-center rounded cursor-pointer transition-all duration-200 hover:bg-accent relative"
      onClick={(e) => {
        e.stopPropagation();
        window.dispatchEvent(
          new CustomEvent('toggle-scheduler', {
            detail: { projectPath: project.path },
          })
        );
      }}
      title={`${projectSchedulerJobs.length} scheduled job(s)`}
    >
      <CalendarClock className="w-3.5 h-3.5 text-muted-foreground" />
      <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-green-500 rounded-full" />
    </div>
  );
}
```

- [ ] **Step 2: Run checks**

Run: `npm run check`
Expected: Pass

- [ ] **Step 3: Commit**

```bash
git add src/components/sidebar/components/DesktopProjectHeader.tsx
git commit -m "feat: add scheduler indicator to project list"
```

---

### Task 7: Verification

- [ ] **Step 1: Run full quality checks**

Run: `npm run check`
Expected: typecheck + lint + format all pass.

- [ ] **Step 2: Manual verification**

Start the dev server and verify in browser:

1. Open FAB menu → "调度" button should appear
2. Click it → FloatingScheduler panel opens (empty state: "暂无调度任务")
3. Panel is draggable and resizable
4. Close and reopen browser → panel visibility and position restored
5. From a Claude session, create a scheduler job via MCP: `ccui_action(action='scheduler_create', params={name: 'Test Job', project_path: '...', prompt: 'hello', schedule_type: 'cron', cron_expr: '*/2 * * * *'})`
6. FloatingScheduler should show the new job within 30s
7. Job row shows: name, cron human text, countdown, run count, action buttons
8. Click Pause → status changes to paused
9. Click Resume → status returns to active
10. Click History → expand shows run records
11. Click session link in run history → navigates to that session
12. In sidebar, project with the scheduler job shows CalendarClock icon
13. Click the icon → FloatingScheduler opens filtered to that project
14. Existing Claude Code ScheduledTasksPopover (Timer icon) still works independently

- [ ] **Step 3: Final commit if any fixes needed**

```bash
git add -A
git commit -m "fix: address verification findings"
```
