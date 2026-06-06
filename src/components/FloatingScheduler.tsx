import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import Tooltip from '@/components/Tooltip';
import Markdown from '@/features/chat/components/Markdown';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useSchedulerJobs } from '@/hooks/useSchedulerJobs';
import { createLogger } from '@/utils/logger';
import { bringToFront } from '@/utils/windowZIndex';

import type { JobRun, SchedulerJob } from '@/hooks/useSchedulerJobs';
import type { CSSProperties } from 'react';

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

const runStatusIcon: Record<string, { icon: string; color: string }> = {
  completed: { icon: '✓', color: 'text-green-500' },
  failed: { icon: '✗', color: 'text-red-500' },
  skipped: { icon: '⊘', color: 'text-gray-400' },
  running: { icon: '◎', color: 'text-blue-500 animate-pulse' },
};

function getStatusDotClass(job: SchedulerJob): string {
  if (job.status === 'paused' && job.paused_reason === 'consecutive_failures') {
    return 'bg-red-500';
  }
  if (job.status === 'active' && job.last_run_status === 'failed') {
    return 'bg-orange-500';
  }
  if (job.status === 'paused') return 'bg-yellow-500';
  if (job.status === 'completed') return 'bg-gray-400';
  return 'bg-green-500'; // active + healthy
}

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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: (...args: any[]) => any;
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
              {new Date(run.fired_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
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

// ── PromptHoverCard ─────────────────────────────────────────
//
// Hover-card for the scheduler row prompt. Mirrors the InfoTooltip pattern
// from EfficiencyMonitor.tsx: createPortal to document.body so the card can
// overflow the floating panel, fixed-position with viewport-edge clamping,
// and a 200ms grace period on leave so the mouse can travel from the icon
// to the card to scroll / copy text. Content is rendered through the shared
// Markdown component so prompts get the same code-block / heading / list
// styling as the rest of the app.

function PromptHoverCard({
  prompt,
  emptyLabel,
}: {
  prompt: string | null | undefined;
  emptyLabel: string;
}) {
  const hasPrompt = !!(prompt && prompt.trim());
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePos = useCallback(() => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const cardW = 384; // w-96
    // Prefer left-aligned with the icon; flip if it would overflow the right edge.
    let left = r.left;
    if (left + cardW > window.innerWidth - 8) {
      left = r.right - cardW;
    }
    if (left < 8) left = 8;
    setPos({ top: r.bottom + 4, left });
  }, []);

  const handleEnter = () => {
    if (!hasPrompt) return;
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    updatePos();
    setShow(true);
  };

  const handleLeave = () => {
    hideTimer.current = setTimeout(() => setShow(false), 200);
  };

  const handleCardEnter = () => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  useEffect(() => {
    if (!show) return;
    const onUpdate = () => updatePos();
    window.addEventListener('scroll', onUpdate, true);
    window.addEventListener('resize', onUpdate);
    return () => {
      window.removeEventListener('scroll', onUpdate, true);
      window.removeEventListener('resize', onUpdate);
    };
  }, [show, updatePos]);

  // Cleanup pending hide timer on unmount.
  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label="View prompt"
        disabled={!hasPrompt}
        title={hasPrompt ? undefined : emptyLabel}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        onFocus={handleEnter}
        onBlur={handleLeave}
        className={
          hasPrompt
            ? 'shrink-0 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'
            : 'shrink-0 text-gray-300 dark:text-gray-600 cursor-not-allowed'
        }
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      {hasPrompt &&
        show &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={cardRef}
            onMouseEnter={handleCardEnter}
            onMouseLeave={handleLeave}
            className="fixed z-[9999] w-96 max-h-96 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl p-3 text-xs text-gray-700 dark:text-gray-300"
            style={{ top: pos.top, left: pos.left }}
          >
            <Markdown className="prose prose-sm prose-gray max-w-none dark:prose-invert text-xs leading-relaxed">
              {prompt as string}
            </Markdown>
          </div>,
          document.body
        )}
    </>
  );
}

// ── SchedulerJobRow ─────────────────────────────────────────

export function SchedulerJobRow({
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: (...args: any[]) => any;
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
          {(() => {
            const dotClass = `w-2 h-2 rounded-full shrink-0 ${getStatusDotClass(job)}`;
            const tip =
              job.status === 'paused' && job.paused_reason === 'consecutive_failures'
                ? t(
                    'scheduler.autoPausedTip',
                    'Auto-paused after 3 consecutive failures. Resume to retry.'
                  )
                : job.status === 'active' && job.last_run_status === 'failed'
                  ? `${t('scheduler.lastRunFailed', 'Last run failed')}: ${job.last_run_error?.slice(0, 200) ?? ''}`
                  : '';
            return tip ? (
              <Tooltip content={tip} position="bottom" delay={200}>
                <span className={dotClass} />
              </Tooltip>
            ) : (
              <span className={dotClass} />
            );
          })()}
          <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate min-w-0">
            {job.name}
          </span>
          <PromptHoverCard prompt={job.prompt} emptyLabel={t('scheduler.noPrompt', 'No prompt')} />
          <span className="text-[10px] text-gray-400 shrink-0 ml-auto">
            {projectName(job.project_path)}
          </span>
        </div>

        <div className="mt-1 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
          <span>
            {job.schedule_type === 'cron'
              ? `${t('scheduler.cron', 'cron')}: ${job.cron_human ?? job.cron_expr}`
              : `${t('scheduler.oneShot', 'one-shot')}: ${job.next_fire_time ? new Date(job.next_fire_time).toLocaleString() : '—'}`}
          </span>
          {job.status === 'active' && (
            <span>
              {t('scheduler.nextFire', 'Next')}: {countdown}
            </span>
          )}
          {job.status === 'completed' && <span>{t('scheduler.completed', 'Completed')}</span>}
          {job.status === 'paused' && job.paused_reason === 'consecutive_failures' && (
            <span className="text-red-500 font-medium">
              ⚠ {t('scheduler.autoPaused', 'Auto-paused (failures)')}
            </span>
          )}
          {job.status === 'active' && job.last_run_status === 'failed' && (
            <span className="text-orange-500" title={job.last_run_error ?? ''}>
              {t('scheduler.lastRunFailed', 'Last run failed')}
            </span>
          )}
        </div>

        <div className="mt-1 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
          <span>{runsText}</span>
          {job.execution_mode === 'target_session' && job.target_session_id ? (
            <span className="flex items-center gap-1 min-w-0">
              <span className="shrink-0">
                {t('scheduler.targetSessionLabel', 'target session')}:
              </span>
              <button
                type="button"
                onClick={() => onNavigateToSession?.(job.target_session_id!)}
                title={job.target_session_id}
                className="text-blue-500 hover:underline truncate max-w-[180px] text-left"
              >
                {job.target_session_summary && job.target_session_summary.trim()
                  ? job.target_session_summary
                  : `${job.target_session_id.slice(0, 10)}…`}
              </button>
            </span>
          ) : (
            <span>{modeLabel}</span>
          )}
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

  const windowRef = useRef<HTMLDivElement>(null);

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const defaultPosition = {
    x: Math.max(50, window.innerWidth - 500),
    y: 100,
  };
  const defaultSize = { width: 440, height: 520 };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingSchedulerPos');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingSchedulerSize',
    { minWidth: 360, minHeight: 300 }
  );

  useEffect(() => {
    if (!visible || isMaximized) return;
    const handleResize = (): void => {
      adjustPositionForViewport(size);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, adjustPositionForViewport]);

  useEffect(() => {
    if (!isResizing) return;
    const handlePointerMove = (e: PointerEvent): void => {
      handleResizeMove(e, setPosition);
    };
    document.addEventListener('pointermove', handlePointerMove);
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [isResizing, handleResizeMove, setPosition]);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((v) => !v);
  }, []);

  const toggleMaximize = useCallback(() => {
    setIsMinimized(false);
    if (isMaximized) {
      setIsMaximized(false);
      if (beforeMaximize) {
        setPosition(beforeMaximize.position);
        setSize(beforeMaximize.size);
      }
    } else {
      setBeforeMaximize({ position, size });
      setIsMaximized(true);
    }
  }, [isMaximized, position, size, beforeMaximize, setPosition, setSize]);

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

  if (!visible) return null;

  log.debug('Rendering FloatingScheduler', {
    jobCount: jobs.length,
    filteredCount: filteredJobs.length,
  });

  const windowStyle: CSSProperties = isMaximized
    ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : {
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${size.width}px`,
        height: isMinimized ? 'auto' : `${size.height}px`,
        zIndex,
      };

  return (
    <div
      ref={windowRef}
      style={windowStyle}
      onMouseDown={handleFocus}
      className={`
        bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg shadow-2xl
        flex flex-col overflow-hidden
        ${isDragging ? 'opacity-90' : ''}
        ${isMaximized ? 'rounded-none border-0' : ''}
      `}
    >
      {/* Title bar */}
      <div
        className={`
          bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!isMaximized ? 'cursor-grab' : ''}
          ${isDragging ? 'cursor-grabbing' : ''}
        `}
        onPointerDown={(e) => handlePointerDown(e, windowRef)}
        style={{ touchAction: 'none' }}
        onDoubleClick={toggleMaximize}
      >
        <div className="flex items-center space-x-3">
          {/* macOS window buttons */}
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={onClose}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title="Close"
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMinimized ? 'Expand' : 'Minimize'}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* Title */}
          <div className="flex items-center space-x-2">
            <CalendarClock size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('scheduler.title', 'Scheduled Jobs')}
            </span>
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          {activeCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-medium bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded mr-1">
              {activeCount} active
            </span>
          )}
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? 'Expand' : 'Minimize'}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? 'Restore' : 'Maximize'}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title="Close"
          >
            <X size={14} />
          </button>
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
            {loading && <span className="text-[10px] text-gray-400 ml-auto">loading…</span>}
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
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-3 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onPointerDown={(e) => handleResizePointerDown(e, 'top', position)}
          />
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-left', position)}
          />
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-right', position)}
          />
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-left', position)}
          />
        </>
      )}
    </div>
  );
};

export default FloatingScheduler;
