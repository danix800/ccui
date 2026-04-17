import {
  CheckCircle,
  ClipboardList,
  Clock,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  X,
  XCircle,
} from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useHarnessData } from '@/hooks/useHarnessData';
import { bringToFront } from '@/utils/windowZIndex';

import type {
  CompletionPayload,
  CycleSummary,
  EvaluationPayload,
  EvaluatorIssue,
  FeatureItem,
  FeatureStats,
  HarnessEvent,
  HarnessReport,
} from '@shared/types/harness';
import type { CSSProperties } from 'react';

type HarnessTab = 'features' | 'reports' | 'timeline';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface FloatingHarnessProps {
  sessionId: string | null;
  onClose?: () => void;
  visible?: boolean;
}

// ── Status Badge helpers ──

function statusBadgeVariant(
  status: string
): 'success' | 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'in_progress':
      return 'default';
    case 'pending':
      return 'secondary';
    case 'blocked':
      return 'destructive';
    case 'skipped':
      return 'outline';
    default:
      return 'secondary';
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TFn = (...args: any[]) => any;

function statusLabel(status: string, t: TFn): string {
  switch (status) {
    case 'completed':
      return t('harness.completed', 'Completed');
    case 'in_progress':
      return t('harness.inProgress', 'In Progress');
    case 'pending':
      return t('harness.pending', 'Pending');
    case 'blocked':
      return t('harness.blocked', 'Blocked');
    case 'skipped':
      return t('harness.skipped', 'Skipped');
    default:
      return status;
  }
}

// ── Sub-components ──

function ProgressBar({ stats }: { stats: FeatureStats }) {
  const total = stats.total || 1;
  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`;
  return (
    <div className="w-full h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden flex">
      {stats.completed > 0 && (
        <div className="bg-green-500 h-full" style={{ width: pct(stats.completed) }} />
      )}
      {stats.inProgress > 0 && (
        <div className="bg-blue-500 h-full" style={{ width: pct(stats.inProgress) }} />
      )}
      {stats.blocked > 0 && (
        <div className="bg-red-500 h-full" style={{ width: pct(stats.blocked) }} />
      )}
      {stats.skipped > 0 && (
        <div className="bg-gray-400 h-full" style={{ width: pct(stats.skipped) }} />
      )}
    </div>
  );
}

function FeatureItemRow({ item, t }: { item: FeatureItem; t: TFn }) {
  return (
    <div className="flex items-start gap-2 py-1.5 px-2 border-b border-gray-100 dark:border-gray-800 last:border-0">
      <Badge variant={statusBadgeVariant(item.status)} className="mt-0.5 shrink-0 text-[10px]">
        {statusLabel(item.status, t)}
      </Badge>
      <div className="min-w-0 flex-1">
        <span className="text-sm text-gray-700 dark:text-gray-200">{item.name}</span>
        {item.notes && (
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">{item.notes}</p>
        )}
      </div>
    </div>
  );
}

// ── Features Tab ──

function FeaturesTab({
  items,
  stats,
  t,
}: {
  items: FeatureItem[];
  stats: FeatureStats | null;
  t: TFn;
}) {
  if (!stats) return null;
  return (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto h-full">
      <ProgressBar stats={stats} />
      <div className="text-xs text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3 gap-y-1">
        <span>
          {stats.completed}/{stats.total} {t('harness.completed', 'completed')}
        </span>
        {stats.inProgress > 0 && (
          <span>
            {stats.inProgress} {t('harness.inProgress', 'in progress')}
          </span>
        )}
        {stats.pending > 0 && (
          <span>
            {stats.pending} {t('harness.pending', 'pending')}
          </span>
        )}
        {stats.blocked > 0 && (
          <span className="text-red-500">
            {stats.blocked} {t('harness.blocked', 'blocked')}
          </span>
        )}
      </div>
      <div className="flex flex-col">
        {items.map((item) => (
          <FeatureItemRow key={item.id} item={item} t={t} />
        ))}
      </div>
    </div>
  );
}

// ── PGE Cycle Summary Card ──

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function outcomeColor(outcome: string | null): string {
  switch (outcome) {
    case 'approve':
      return 'text-green-400';
    case 'require_fix':
      return 'text-yellow-400';
    case 'human_review':
      return 'text-orange-400';
    default:
      return 'text-gray-400';
  }
}

function outcomeIcon(outcome: string | null): string {
  switch (outcome) {
    case 'approve':
      return '\u2705';
    case 'require_fix':
      return '\u26A0\uFE0F';
    case 'human_review':
      return '\uD83D\uDC41';
    default:
      return '\u2014';
  }
}

export function PGECycleSummaryCard({ summary }: { summary: CycleSummary }) {
  const { featureStats, evaluatorIssues } = summary;
  return (
    <div className="bg-gray-800 rounded-lg border border-gray-700 p-3 space-y-2">
      <div className="text-xs font-medium text-gray-300">PGE Cycle Summary</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div className="text-gray-400">
          Duration:{' '}
          <span className="text-gray-200">
            {summary.cycleDurationMs != null ? formatDuration(summary.cycleDurationMs) : '\u2014'}
          </span>
        </div>
        <div className="text-gray-400">
          Iterations: <span className="text-gray-200">{summary.iterationCount}</span>
        </div>
        <div className="text-gray-400">
          Outcome:{' '}
          <span className={outcomeColor(summary.outcome)}>
            {outcomeIcon(summary.outcome)} {summary.outcome ?? 'unknown'}
          </span>
        </div>
        <div className="text-gray-400">
          Features:{' '}
          <span className="text-gray-200">
            {featureStats.completed}/{featureStats.total} completed
          </span>
        </div>
        <div className="col-span-2 text-gray-400">
          Issues: <span className="text-red-400">{evaluatorIssues.high} high</span>
          {' / '}
          <span className="text-yellow-400">{evaluatorIssues.medium} med</span>
          {' / '}
          <span className="text-gray-300">{evaluatorIssues.low} low</span>
        </div>
      </div>
    </div>
  );
}

// ── Reports Tab ──

function PassFailIcon({ status }: { status: 'pass' | 'fail' | 'skip' | boolean }) {
  const resolved = status === true ? 'pass' : status === false ? 'fail' : status;
  if (resolved === 'skip') return <Minus size={14} className="text-gray-400 shrink-0" />;
  return resolved === 'pass' ? (
    <CheckCircle size={14} className="text-green-500 shrink-0" />
  ) : (
    <XCircle size={14} className="text-red-500 shrink-0" />
  );
}

function CompletionReportSection({ report }: { report: HarnessReport }) {
  const payload = report.payload as CompletionPayload;
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
          Completion Report
        </span>
        <Badge variant={payload.status === 'completed' ? 'success' : 'destructive'}>
          {payload.status}
        </Badge>
      </div>
      {payload.taskDescription && (
        <p className="text-xs text-gray-500 dark:text-gray-400">{payload.taskDescription}</p>
      )}
      {/* Self-evaluation */}
      {payload.selfEvaluation && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
            Self-Evaluation
          </span>
          <div className="flex gap-3 text-xs">
            <span className="flex items-center gap-1">
              <PassFailIcon status={payload.selfEvaluation?.eslint ?? 'skip'} /> ESLint
            </span>
            <span className="flex items-center gap-1">
              <PassFailIcon status={payload.selfEvaluation?.typecheck ?? 'skip'} /> Typecheck
            </span>
            <span className="flex items-center gap-1">
              <PassFailIcon status={payload.selfEvaluation?.test ?? 'skip'} /> Tests
            </span>
          </div>
        </div>
      )}
      {/* Test results (string form) */}
      {typeof (payload as unknown as Record<string, unknown>).testResults === 'string' && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Test Results</span>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {(payload as unknown as Record<string, unknown>).testResults as string}
          </p>
        </div>
      )}
      {/* Outputs */}
      {Array.isArray(payload.outputs) && payload.outputs.length > 0 && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Outputs</span>
          <ul className="text-xs text-gray-500 dark:text-gray-400 list-disc list-inside">
            {payload.outputs.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        </div>
      )}
      {/* Changed files (fallback when outputs is absent) */}
      {!Array.isArray(payload.outputs) &&
        Array.isArray((payload as unknown as Record<string, unknown>).changedFiles) && (
          <div className="space-y-1">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
              Changed Files
            </span>
            <ul className="text-xs text-gray-500 dark:text-gray-400 list-disc list-inside">
              {((payload as unknown as Record<string, unknown>).changedFiles as string[]).map(
                (f, i) => (
                  <li key={i}>{f}</li>
                )
              )}
            </ul>
          </div>
        )}
      {/* Known issues */}
      {Array.isArray(payload.knownIssues) && payload.knownIssues.length > 0 && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Known Issues</span>
          <ul className="text-xs text-red-400 list-disc list-inside">
            {payload.knownIssues.map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function IssueRow({ issue }: { issue: EvaluatorIssue }) {
  const severityVariant =
    issue.severity === 'high' ? 'destructive' : issue.severity === 'medium' ? 'default' : 'outline';
  return (
    <div className="text-xs border-b border-gray-100 dark:border-gray-800 py-1.5 last:border-0">
      <div className="flex items-center gap-2">
        <Badge variant={severityVariant} className="text-[10px]">
          {issue.severity}
        </Badge>
        <span className="text-gray-500 dark:text-gray-400 font-mono">
          {issue.file}:{issue.line}
        </span>
      </div>
      <p className="text-gray-600 dark:text-gray-300 mt-0.5">{issue.description}</p>
      {issue.suggestion && (
        <p className="text-gray-400 dark:text-gray-500 italic mt-0.5">{issue.suggestion}</p>
      )}
    </div>
  );
}

function EvaluationReportSection({ report }: { report: HarnessReport }) {
  const payload = report.payload as EvaluationPayload;
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
          Evaluation Report
        </span>
        <div className="flex items-center gap-2">
          <Badge variant={payload.overall === 'pass' ? 'success' : 'destructive'}>
            {payload.overall}
          </Badge>
          {report.recommendation && (
            <Badge
              variant={
                report.recommendation === 'approve'
                  ? 'success'
                  : report.recommendation === 'require_fix'
                    ? 'destructive'
                    : 'default'
              }
            >
              {report.recommendation}
            </Badge>
          )}
        </div>
      </div>

      {/* Phase 1 */}
      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 1</span>
          <PassFailIcon status={payload.phase1?.status === 'pass'} />
        </div>
        {payload.phase1?.details && (
          <div className="flex gap-3 text-xs">
            <span className="flex items-center gap-1">
              <PassFailIcon status={payload.phase1.details.eslint?.status === 'pass'} /> ESLint
            </span>
            <span className="flex items-center gap-1">
              <PassFailIcon status={payload.phase1.details.typecheck?.status === 'pass'} />{' '}
              Typecheck
            </span>
            <span className="flex items-center gap-1">
              <PassFailIcon status={payload.phase1.details.test?.status === 'pass'} /> Tests
              {payload.phase1.details.test && (
                <span className="text-gray-400">
                  ({payload.phase1.details.test.passed}/{payload.phase1.details.test.total})
                </span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* Phase 2 */}
      {payload.phase2 && (
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 2</span>
            <PassFailIcon status={payload.phase2.status === 'pass'} />
          </div>
          {payload.phase2.issues?.length > 0 && (
            <div className="ml-2">
              {payload.phase2.issues.map((issue, i) => (
                <IssueRow key={i} issue={issue} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Phase 3 */}
      {payload.phase3 && payload.phase3.status !== 'not_triggered' && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 3</span>
          {payload.phase3.findings?.length > 0 && (
            <div className="ml-2">
              {payload.phase3.findings.map((f, i) => (
                <IssueRow key={i} issue={f} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Summary */}
      {payload.summary && (
        <div className="text-xs text-gray-500 dark:text-gray-400 border-t border-gray-200 dark:border-gray-700 pt-2 mt-2">
          {payload.summary}
        </div>
      )}
    </div>
  );
}

function ReportsTab({
  reports,
  cycleSummary,
}: {
  reports: HarnessReport[];
  cycleSummary: CycleSummary | null;
}) {
  const completions = reports.filter((r) => r.type === 'completion');
  const evaluations = reports.filter((r) => r.type === 'evaluation');
  return (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto h-full">
      {cycleSummary?.cycleEndedAt && <PGECycleSummaryCard summary={cycleSummary} />}
      {completions.map((r) => (
        <CompletionReportSection key={r.id} report={r} />
      ))}
      {evaluations.map((r) => (
        <EvaluationReportSection key={r.id} report={r} />
      ))}
      {reports.length === 0 && (
        <div className="text-center text-xs text-gray-400 dark:text-gray-500 py-8">
          No reports yet
        </div>
      )}
    </div>
  );
}

// ── Timeline Tab ──

function eventColor(eventType: string): string {
  if (
    eventType === 'approved' ||
    eventType === 'completion_submitted' ||
    eventType === 'evaluation_submitted'
  )
    return 'bg-green-500';
  if (eventType === 'session_timeout' || eventType.includes('fail') || eventType.includes('reject'))
    return 'bg-red-500';
  if (eventType === 'iteration_requested' || eventType.includes('blocked')) return 'bg-yellow-500';
  if (eventType.includes('start') || eventType.includes('progress')) return 'bg-blue-500';
  return 'bg-gray-400';
}

function TimelineTab({ events }: { events: HarnessEvent[] }) {
  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 py-8">
        <Clock size={24} className="mb-2 opacity-50" />
        <span className="text-xs">No events yet</span>
      </div>
    );
  }
  return (
    <div className="p-3 overflow-y-auto h-full">
      <div className="relative ml-3 border-l-2 border-gray-200 dark:border-gray-700 space-y-3">
        {events.map((evt) => (
          <div key={evt.id} className="relative pl-5">
            <div
              className={`absolute -left-[5px] top-1.5 w-2 h-2 rounded-full ${eventColor(evt.eventType)}`}
            />
            <div className="text-xs">
              <span className="font-medium text-gray-700 dark:text-gray-200">{evt.eventType}</span>
              <span className="text-gray-400 dark:text-gray-500 ml-2">
                {new Date(evt.createdAt).toLocaleTimeString()}
              </span>
            </div>
            <div className="text-[10px] text-gray-400 dark:text-gray-500 font-mono truncate">
              {evt.sessionId}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main Component ──

const FloatingHarness: React.FC<FloatingHarnessProps> = ({
  sessionId,
  onClose,
  visible = true,
}) => {
  const { t } = useTranslation('chat');
  const [activeTab, setActiveTab] = useState<HarnessTab>('features');
  const [isMinimized, setIsMinimized] = useState(
    () => localStorage.getItem('floatingHarnessMinimized') === 'true'
  );
  const [isMaximized, setIsMaximized] = useState(
    () => localStorage.getItem('floatingHarnessMaximized') === 'true'
  );
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: Position;
    size: Size;
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());

  useEffect(() => {
    localStorage.setItem('floatingHarnessMinimized', String(isMinimized));
  }, [isMinimized]);
  useEffect(() => {
    localStorage.setItem('floatingHarnessMaximized', String(isMaximized));
  }, [isMaximized]);

  const windowRef = useRef<HTMLDivElement>(null);
  const { featureList, featureStats, cycleSummary, reports, events, isLoading, hasData, refresh } =
    useHarnessData(sessionId);

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  // Auto-poll every 10 s when visible and not minimized
  useEffect(() => {
    if (!visible || isMinimized) return;
    const id = setInterval(() => {
      if (!isLoading) {
        refresh();
      }
    }, 10_000);
    return () => clearInterval(id);
  }, [visible, isMinimized, isLoading, refresh]);

  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 700) / 2),
    y: Math.max(50, (window.innerHeight - 450) / 2),
  };
  const defaultSize: Size = { width: 700, height: 450 };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingHarnessPosition');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingHarnessSize'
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

  const handleTitleDoubleClick = useCallback(() => {
    toggleMaximize();
  }, [toggleMaximize]);

  if (!visible) return null;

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

  const tabs: { key: HarnessTab; label: string }[] = [
    { key: 'features', label: t('harness.features', 'Features') },
    { key: 'reports', label: t('harness.reports', 'Reports') },
    { key: 'timeline', label: t('harness.timeline', 'Timeline') },
  ];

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
      {/* Title Bar */}
      <div
        className={`
          bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!isMaximized ? 'cursor-grab' : ''}
          ${isDragging ? 'cursor-grabbing' : ''}
        `}
        onPointerDown={(e) => handlePointerDown(e, windowRef)}
        style={{ touchAction: 'none' }}
        onDoubleClick={handleTitleDoubleClick}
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
            <ClipboardList size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('fab.harness', 'Harness')}
            </span>
          </div>

          {/* Tabs */}
          <div className="flex items-center space-x-0.5 bg-gray-200 dark:bg-gray-700 rounded p-0.5 ml-2 window-controls">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`px-2 py-0.5 rounded text-xs transition-colors ${
                  activeTab === tab.key
                    ? 'bg-white dark:bg-gray-600 text-gray-700 dark:text-gray-200 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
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
        <div className="flex-1 min-h-0 overflow-hidden">
          {isLoading && !hasData ? (
            <div className="flex items-center justify-center h-full">
              <Loader2 size={24} className="animate-spin text-gray-400" />
            </div>
          ) : !hasData ? (
            <div className="flex flex-col items-center justify-center h-full">
              <ClipboardList size={48} className="mb-3 text-gray-300 dark:text-gray-600" />
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {t('harness.noData', 'No harness data for this session')}
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'features' && (
                <FeaturesTab items={featureList?.items ?? []} stats={featureStats} t={t} />
              )}
              {activeTab === 'reports' && (
                <ReportsTab reports={reports} cycleSummary={cycleSummary} />
              )}
              {activeTab === 'timeline' && <TimelineTab events={events} />}
            </>
          )}
        </div>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('fab.harness', 'Harness')} — {t('harness.minimized', 'minimized')}
        </div>
      )}

      {/* Resize handles */}
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-1 cursor-ns-resize resize-handle hover:bg-blue-500/30"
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

export default FloatingHarness;
