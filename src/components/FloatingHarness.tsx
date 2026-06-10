import {
  CheckCircle,
  ClipboardList,
  Clock,
  ExternalLink,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { DependencyGraph } from '@/components/DependencyGraph';
import { DependencyMatrix } from '@/components/DependencyMatrix';
import { statusBadgeVariant, statusLabel } from '@/components/FloatingHarness.utils';
import { Badge } from '@/components/ui/badge';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useFeatureLists } from '@/hooks/useFeatureLists';
import { useHarnessData } from '@/hooks/useHarnessData';
import { bringToFront } from '@/utils/windowZIndex';
import { formatOutputItem } from '@shared/utils/harnessOutputs';

import type { TFn } from '@/components/FloatingHarness.utils';
import type {
  CompletionPayload,
  CycleSummary,
  EvaluationPayload,
  EvaluatorIssue,
  FeatureItem,
  FeatureList,
  FeatureListSummary,
  FeatureStats,
  HarnessEvent,
  HarnessMetrics,
  HarnessReport,
  HarnessSession,
  OutputItem,
  ValidationPayload,
} from '@shared/types/harness';
import type { CSSProperties } from 'react';

export type HarnessTab =
  | 'features'
  | 'reports'
  | 'timeline'
  | 'dependencies'
  | 'matrix'
  | 'sessions'
  | 'metrics';
type ListFilter = 'all' | 'active' | 'completed';

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface FloatingHarnessProps {
  onClose?: () => void;
  visible?: boolean;
  currentMainSessionId?: string | null;
  onNavigateToSession?: (sessionId: string) => void;
}

// ── Time helpers ──

function parseUTC(isoDate: string): Date {
  // Ensure UTC interpretation for timestamps without timezone info.
  // SQLite CURRENT_TIMESTAMP returns UTC without 'Z' suffix (e.g. "2026-04-17 11:29:53")
  let dateStr = isoDate;
  if (
    !dateStr.endsWith('Z') &&
    !dateStr.includes('+') &&
    !/T\d{2}:\d{2}:\d{2}\.\d+[+-]/.test(dateStr)
  ) {
    dateStr = dateStr.replace(' ', 'T') + 'Z';
  }
  return new Date(dateStr);
}

function timeAgo(isoDate: string): string {
  const diffMs = Date.now() - parseUTC(isoDate).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

// ── Sub-components ──

export function ProgressBar({ stats }: { stats: FeatureStats }) {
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
        <div className="bg-yellow-400 h-full" style={{ width: pct(stats.skipped) }} />
      )}
    </div>
  );
}

export function FeatureItemRow({ item, t }: { item: FeatureItem; t: TFn }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetails = Boolean(
    item.brief || item.description || item.acceptanceCriteria || item.scopeFiles?.length
  );

  return (
    <div className="border-b border-gray-100 dark:border-gray-800 last:border-0">
      <div
        className={`flex items-start gap-2 py-1.5 px-2 ${hasDetails ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50' : ''}`}
        onClick={() => hasDetails && setExpanded(!expanded)}
      >
        {hasDetails && (
          <span
            className={`text-gray-400 text-xs mt-1 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`}
          >
            ▶
          </span>
        )}
        <Badge variant={statusBadgeVariant(item.status)} className="mt-0.5 shrink-0 text-[10px]">
          {statusLabel(item.status, t)}
        </Badge>
        <div className="min-w-0 flex-1">
          <span className="text-sm text-gray-700 dark:text-gray-200">{item.name}</span>
          {item.notes && (
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">{item.notes}</p>
          )}
        </div>
        {(item.completedAt || item.createdAt) && (
          <span className="text-[10px] text-gray-400 dark:text-gray-500 shrink-0">
            {timeAgo(
              item.status === 'completed' && item.completedAt ? item.completedAt : item.createdAt!
            )}
          </span>
        )}
      </div>

      {expanded && (
        <div className="px-4 pb-2 space-y-2 ml-4 border-l-2 border-gray-200 dark:border-gray-700">
          {item.brief && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">Brief</span>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                {item.brief}
              </p>
            </div>
          )}
          {item.description && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">Description</span>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                {item.description}
              </p>
            </div>
          )}
          {item.acceptanceCriteria && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">
                Acceptance Criteria
              </span>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                {item.acceptanceCriteria}
              </p>
            </div>
          )}
          {item.scopeFiles && item.scopeFiles.length > 0 && (
            <div>
              <span className="text-[10px] font-medium text-gray-500 uppercase">Scope Files</span>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {item.scopeFiles.map((f) => (
                  <span
                    key={f}
                    className="text-[10px] font-mono bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
          )}
          {item.assignedSessionId && (
            <div className="text-[10px] text-gray-400">
              Assigned: <span className="font-mono">{item.assignedSessionId.slice(0, 16)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Features Tab ──

export function FeaturesTab({
  items,
  stats,
  featureList,
  t,
}: {
  items: FeatureItem[];
  stats: FeatureStats | null;
  featureList: FeatureList | null;
  t: TFn;
}) {
  const [showMeta, setShowMeta] = useState(false);
  if (!stats) return null;

  const hasMeta =
    featureList?.brief ||
    featureList?.validationCriteria?.length ||
    featureList?.scopeFiles?.length;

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

      {hasMeta && (
        <div>
          <button
            onClick={() => setShowMeta(!showMeta)}
            className="text-[10px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
          >
            <span className={`transition-transform ${showMeta ? 'rotate-90' : ''}`}>▶</span>
            {showMeta ? 'Hide Details' : 'Show Details'}
          </button>
          {showMeta && (
            <div className="mt-2 space-y-2 bg-gray-50 dark:bg-gray-800/50 rounded-md p-2">
              {featureList?.brief && (
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase">Brief</span>
                  <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 whitespace-pre-wrap">
                    {featureList.brief}
                  </p>
                </div>
              )}
              {featureList?.validationCriteria && featureList.validationCriteria.length > 0 && (
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase">
                    Validation Criteria
                  </span>
                  <div className="space-y-1 mt-0.5">
                    {featureList.validationCriteria.map((c) => (
                      <div key={c.id} className="flex items-start gap-1.5 text-xs">
                        <span className="text-gray-400 shrink-0">•</span>
                        <span className="text-gray-600 dark:text-gray-300">{c.description}</span>
                        {c.type && (
                          <Badge variant="outline" className="text-[9px] shrink-0">
                            {c.type}
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {featureList?.scopeFiles && featureList.scopeFiles.length > 0 && (
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase">
                    Scope Files
                  </span>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {featureList.scopeFiles.map((f) => (
                      <span
                        key={f}
                        className="text-[10px] font-mono bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded"
                      >
                        {f}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {(featureList?.budgetClass || featureList?.maxIterations) && (
                <div className="flex gap-2">
                  {featureList.budgetClass && (
                    <Badge variant="secondary" className="text-[10px]">
                      Budget: {featureList.budgetClass}
                    </Badge>
                  )}
                  {featureList.maxIterations && (
                    <Badge variant="secondary" className="text-[10px]">
                      Max iterations: {featureList.maxIterations}
                    </Badge>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col">
        {items.map((item) => (
          <FeatureItemRow key={item.id} item={item} t={t} />
        ))}
      </div>
    </div>
  );
}

// ── PGE Cycle Summary Card ──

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
  const hasBreakdown = summary.timeoutCount != null && summary.rejectionCount != null;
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
          {hasBreakdown ? (
            <>
              Iterations:{' '}
              <span className="text-gray-200">
                {summary.trueIterationCount ?? summary.iterationCount}
              </span>
              {(summary.timeoutCount ?? 0) > 0 && (
                <span className="text-yellow-400 ml-1" title="Timeouts">
                  ⏱ {summary.timeoutCount}
                </span>
              )}
              {(summary.rejectionCount ?? 0) > 0 && (
                <span className="text-red-400 ml-1" title="Rejections">
                  ✕ {summary.rejectionCount}
                </span>
              )}
            </>
          ) : (
            <>
              Iterations: <span className="text-gray-200">{summary.iterationCount}</span>
            </>
          )}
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

function CompletionReportSection({
  report,
  sessions,
}: {
  report: HarnessReport;
  sessions: HarnessSession[];
}) {
  const payload = report.payload as CompletionPayload;
  const session = sessions.find((s) => s.sessionId === report.sessionId);
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
            Completion Report
          </span>
          <span className="text-[10px] text-gray-400 dark:text-gray-500">
            {timeAgo(report.createdAt)}
          </span>
          {session && (
            <Badge variant="secondary" className="text-[10px]">
              {session.role}
            </Badge>
          )}
        </div>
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
              <li key={i}>{formatOutputItem(o)}</li>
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
              {((payload as unknown as Record<string, unknown>).changedFiles as unknown[]).map(
                (f, i) => (
                  <li key={i}>{formatOutputItem(f as OutputItem)}</li>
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
              <li key={i}>{typeof issue === 'string' ? issue : JSON.stringify(issue)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function groupIssuesBySeverity(
  issues: EvaluatorIssue[]
): { severity: string; issues: EvaluatorIssue[] }[] {
  const order = ['high', 'medium', 'low'] as const;
  const grouped = new Map<string, EvaluatorIssue[]>();
  for (const issue of issues) {
    const sev = issue.severity ?? 'low';
    if (!grouped.has(sev)) grouped.set(sev, []);
    grouped.get(sev)!.push(issue);
  }
  return order.filter((s) => grouped.has(s)).map((s) => ({ severity: s, issues: grouped.get(s)! }));
}

const severityHeaderColor: Record<string, string> = {
  high: 'text-red-400 border-red-400/30',
  medium: 'text-yellow-400 border-yellow-400/30',
  low: 'text-blue-400 border-blue-400/30',
};

function IssueRow({ issue }: { issue: EvaluatorIssue }) {
  const severityVariant =
    issue.severity === 'high' ? 'destructive' : issue.severity === 'medium' ? 'default' : 'outline';
  return (
    <div className="text-xs border-b border-gray-100 dark:border-gray-800 py-1.5 last:border-0">
      <div className="flex items-center gap-2">
        <Badge variant={severityVariant} className="text-[10px]">
          {issue.severity}
        </Badge>
        {issue.category && (
          <Badge variant="secondary" className="text-[10px]">
            {issue.category}
          </Badge>
        )}
        {issue.file && (
          <span className="text-gray-500 dark:text-gray-400 font-mono">
            {issue.file}
            {issue.line != null ? `:${issue.line}` : ''}
          </span>
        )}
      </div>
      <p className="text-gray-600 dark:text-gray-300 mt-0.5">{issue.description}</p>
      {issue.suggestion && (
        <p className="text-gray-400 dark:text-gray-500 italic mt-0.5">{issue.suggestion}</p>
      )}
    </div>
  );
}

function EvaluationReportSection({
  report,
  sessions,
}: {
  report: HarnessReport;
  sessions: HarnessSession[];
}) {
  const payload = report.payload as EvaluationPayload;
  const session = sessions.find((s) => s.sessionId === report.sessionId);
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
            Evaluation Report
          </span>
          <span className="text-[10px] text-gray-400 dark:text-gray-500">
            {timeAgo(report.createdAt)}
          </span>
          {session && (
            <Badge variant="secondary" className="text-[10px]">
              {session.role}
            </Badge>
          )}
        </div>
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

      {/* Phase 2 — grouped by severity */}
      {payload.phase2 && (
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 2</span>
            <PassFailIcon status={payload.phase2.status === 'pass'} />
          </div>
          {payload.phase2.issues?.length > 0 && (
            <div className="ml-2 space-y-2">
              <div className="text-[10px] text-gray-500">
                {payload.phase2.issues.filter((i: EvaluatorIssue) => i.severity === 'high').length}{' '}
                high
                {' / '}
                {
                  payload.phase2.issues.filter((i: EvaluatorIssue) => i.severity === 'medium')
                    .length
                }{' '}
                med
                {' / '}
                {
                  payload.phase2.issues.filter((i: EvaluatorIssue) => i.severity === 'low').length
                }{' '}
                low
              </div>
              {groupIssuesBySeverity(payload.phase2.issues).map((group) => (
                <div key={group.severity}>
                  <div
                    className={`text-[10px] font-medium uppercase border-b pb-0.5 mb-1 ${severityHeaderColor[group.severity] ?? 'text-gray-400 border-gray-700'}`}
                  >
                    {group.severity} ({group.issues.length})
                  </div>
                  {group.issues.map((issue, i) => (
                    <IssueRow key={i} issue={issue} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Phase 3 — grouped by severity */}
      {payload.phase3 && payload.phase3.status !== 'not_triggered' && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 3</span>
          {payload.phase3.findings?.length > 0 && (
            <div className="ml-2 space-y-2">
              {groupIssuesBySeverity(payload.phase3.findings).map((group) => (
                <div key={group.severity}>
                  <div
                    className={`text-[10px] font-medium uppercase border-b pb-0.5 mb-1 ${severityHeaderColor[group.severity] ?? 'text-gray-400 border-gray-700'}`}
                  >
                    {group.severity} ({group.issues.length})
                  </div>
                  {group.issues.map((issue, i) => (
                    <IssueRow key={i} issue={issue} />
                  ))}
                </div>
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

function ValidationReportSection({
  report,
  sessions,
}: {
  report: HarnessReport;
  sessions: HarnessSession[];
}) {
  const payload = report.payload as ValidationPayload;
  const session = sessions.find((s) => s.sessionId === report.sessionId);
  const passCount = payload.testResults?.filter((r) => r.verdict === 'pass').length ?? 0;
  const total = payload.testResults?.length ?? 0;
  const allPass = passCount === total && total > 0;
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
            Validation Report
          </span>
          <span className="text-[10px] text-gray-400 dark:text-gray-500">
            {timeAgo(report.createdAt)}
          </span>
          {session && (
            <Badge variant="secondary" className="text-[10px]">
              {session.role}
            </Badge>
          )}
        </div>
        <Badge variant={allPass ? 'success' : 'destructive'}>
          {passCount}/{total} passed
        </Badge>
      </div>

      {/* Test results */}
      {payload.testResults && payload.testResults.length > 0 && (
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Test Results</span>
          <div className="space-y-1.5">
            {payload.testResults.map((result, i) => (
              <div
                key={result.criterionId ?? i}
                className="border border-gray-100 dark:border-gray-800 rounded p-2 space-y-0.5"
              >
                <div className="flex items-center gap-1.5">
                  <PassFailIcon status={result.verdict} />
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-200">
                    {result.description}
                  </span>
                </div>
                {result.evidence && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 ml-5">{result.evidence}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Summary */}
      {payload.summary && (
        <div className="text-xs text-gray-500 dark:text-gray-400 border-t border-gray-200 dark:border-gray-700 pt-2 mt-2">
          {payload.summary}
        </div>
      )}

      {/* Browser session / app URL */}
      {(payload.browserSession || payload.appUrl) && (
        <div className="flex items-center gap-3 text-[10px] text-gray-400 dark:text-gray-500">
          {payload.browserSession && <span>Session: {payload.browserSession}</span>}
          {payload.appUrl && <span>URL: {payload.appUrl}</span>}
        </div>
      )}
    </div>
  );
}

export function ReportsTab({
  reports,
  cycleSummary,
  sessions,
}: {
  reports: HarnessReport[];
  cycleSummary: CycleSummary | null;
  sessions: HarnessSession[];
}) {
  const completions = reports.filter((r) => r.type === 'completion');
  const evaluations = reports.filter((r) => r.type === 'evaluation');
  const validations = reports.filter((r) => r.type === 'validation');
  return (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto h-full">
      {cycleSummary?.cycleEndedAt && <PGECycleSummaryCard summary={cycleSummary} />}
      {completions.map((r) => (
        <CompletionReportSection key={r.id} report={r} sessions={sessions} />
      ))}
      {evaluations.map((r) => (
        <EvaluationReportSection key={r.id} report={r} sessions={sessions} />
      ))}
      {validations.map((r) => (
        <ValidationReportSection key={r.id} report={r} sessions={sessions} />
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

export function TimelineTab({ events }: { events: HarnessEvent[] }) {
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
                {parseUTC(evt.createdAt).toLocaleTimeString()}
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

// ── Metrics Tab ──

function MetricsSection({ metrics }: { metrics: HarnessMetrics[] }) {
  if (metrics.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 py-8">
        <Clock size={24} className="mb-2 opacity-50" />
        <span className="text-xs">No metrics collected yet</span>
      </div>
    );
  }

  const totalDurationMs = metrics.reduce((s, m) => s + (m.durationMs ?? 0), 0);
  const avgMessages =
    metrics.length > 0 ? metrics.reduce((s, m) => s + m.messageCount, 0) / metrics.length : 0;
  const compressed = metrics.filter((m) => m.contextCompressed).length;
  const timedOut = metrics.filter((m) => m.timedOut).length;

  return (
    <div className="p-3 overflow-y-auto h-full space-y-3">
      {/* Aggregate stats */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Total Duration</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {formatDuration(totalDurationMs)}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Avg Messages</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {avgMessages.toFixed(0)}/session
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Compression</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {compressed}/{metrics.length} sessions
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Timeouts</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {timedOut}/{metrics.length} sessions
          </div>
        </div>
      </div>

      {/* Per-session cards */}
      <div className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase">
        Per Session
      </div>
      {metrics.map((m) => (
        <div
          key={m.id}
          className="border border-gray-200 dark:border-gray-700 rounded-md p-2.5 space-y-1"
        >
          <div className="flex items-center justify-between">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${roleBadgeColor(m.role)}`}
            >
              {m.role}
            </span>
            <span className="text-[10px] text-gray-400">
              {m.durationMs != null ? formatDuration(m.durationMs) : '\u2014'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-[10px] text-gray-500 dark:text-gray-400">
            <span>{m.messageCount} msgs</span>
            <span>{m.toolCallCount} tools</span>
            <span>
              {m.itemsCompleted}/{m.itemsAssigned} items
            </span>
          </div>
          <div className="flex gap-2 text-[10px]">
            {m.contextCompressed && (
              <span className="text-yellow-500" title="Context was compressed">
                compressed
              </span>
            )}
            {m.timedOut && (
              <span className="text-red-400" title="Session timed out">
                timeout
              </span>
            )}
          </div>
          <div className="text-[10px] text-gray-400 font-mono truncate">{m.sessionId}</div>
        </div>
      ))}
    </div>
  );
}

// ── Sessions Tab ──

function sessionStatusVariant(
  status: string
): 'success' | 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'active':
      return 'default';
    case 'failed':
      return 'destructive';
    case 'timed_out':
      return 'outline';
    default:
      return 'secondary';
  }
}

function roleBadgeColor(role: string): string {
  return role === 'generator'
    ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
    : 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300';
}

export function SessionsTab({
  sessions,
  onNavigateToSession,
}: {
  sessions: HarnessSession[];
  onNavigateToSession?: (sessionId: string) => void;
}) {
  if (sessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 py-8">
        <Users size={24} className="mb-2 opacity-50" />
        <span className="text-xs">No sessions yet</span>
      </div>
    );
  }
  return (
    <div className="p-3 overflow-y-auto h-full space-y-2">
      {sessions.map((session) => (
        <div
          key={session.sessionId}
          className="border border-gray-200 dark:border-gray-700 rounded-md p-2.5 space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${roleBadgeColor(session.role)}`}
              >
                {session.role}
              </span>
              <Badge variant={sessionStatusVariant(session.status)} className="text-[10px]">
                {session.status}
              </Badge>
            </div>
            <span className="text-[10px] text-gray-400 dark:text-gray-500">
              #{session.iteration}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <div className="text-[10px] text-gray-400 dark:text-gray-500 font-mono truncate">
              {session.sessionId}
            </div>
            {onNavigateToSession && (
              <button
                onClick={() => onNavigateToSession(session.sessionId)}
                className="p-0.5 rounded text-gray-400 hover:text-blue-500 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shrink-0"
                title="Jump to session"
              >
                <ExternalLink size={10} />
              </button>
            )}
          </div>
          <div className="text-[10px] text-gray-400 dark:text-gray-500">
            {parseUTC(session.createdAt).toLocaleString()}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Tree helpers ──

interface ProjectGroup {
  projectPath: string;
  displayName: string;
  sessions: SessionGroup[];
}

interface SessionGroup {
  sessionId: string;
  featureLists: FeatureListSummary[];
}

function buildTree(featureLists: FeatureListSummary[]): ProjectGroup[] {
  const projectMap = new Map<string, Map<string, FeatureListSummary[]>>();

  for (const fl of featureLists) {
    const proj = fl.projectPath ?? 'Unknown';
    if (!projectMap.has(proj)) projectMap.set(proj, new Map());
    const sessionMap = projectMap.get(proj)!;
    if (!sessionMap.has(fl.sessionId)) sessionMap.set(fl.sessionId, []);
    sessionMap.get(fl.sessionId)!.push(fl);
  }

  const result: ProjectGroup[] = [];
  for (const [projectPath, sessionMap] of projectMap) {
    const lastSegment = projectPath.split('/').filter(Boolean).pop() ?? projectPath;
    const sessions: SessionGroup[] = [];
    for (const [sessionId, fls] of sessionMap) {
      sessions.push({ sessionId, featureLists: fls });
    }
    result.push({ projectPath, displayName: lastSegment, sessions });
  }
  return result;
}

function flStatusIcon(stats: FeatureStats): string {
  if (stats.total === 0) return '\u2014';
  if (stats.completed === stats.total) return '\u2713';
  if (stats.blocked > 0) return '\u2717';
  if (stats.inProgress > 0) return '\u25CB';
  return '\u23F3';
}

// ── Tree Navigation (left panel) ──

function TreeNavigation({
  selectedFL,
  onSelectFL,
  linkedSessionId,
  onNavigateToSession,
}: {
  selectedFL: string | null;
  onSelectFL: (id: string) => void;
  linkedSessionId?: string | null;
  onNavigateToSession?: (sessionId: string) => void;
}) {
  const [filter, setFilter] = useState<ListFilter>('all');
  const statusOption = filter === 'all' ? undefined : filter;
  const { featureLists, loading, error } = useFeatureLists({
    status: statusOption as 'active' | 'completed' | undefined,
  });

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggleCollapse = useCallback((key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  // Filter by linked session when active
  const filtered = linkedSessionId
    ? featureLists.filter((fl) => fl.sessionId === linkedSessionId)
    : featureLists;
  const tree = buildTree(filtered);

  const filters: { key: ListFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'active', label: 'Active' },
    { key: 'completed', label: 'Completed' },
  ];

  return (
    <div className="flex flex-col h-full w-[280px] min-w-[280px] border-r border-gray-200 dark:border-gray-700">
      {/* Filter bar */}
      <div className="flex items-center gap-1 px-3 py-2 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-2 py-0.5 rounded text-xs transition-colors ${
              filter === f.key
                ? 'bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-200'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Tree content */}
      <div className="flex-1 overflow-y-auto py-1">
        {loading && featureLists.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 size={20} className="animate-spin text-gray-400" />
          </div>
        ) : error ? (
          <div className="text-center text-xs text-red-400 py-8">{error}</div>
        ) : tree.length === 0 && linkedSessionId ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 py-8">
            <Link2 size={32} className="mb-2 opacity-30" />
            <p className="text-xs">No PGE workflows for this session</p>
            <p className="text-[10px] mt-1 opacity-70">Unlink to see all workflows</p>
          </div>
        ) : tree.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 py-8">
            <ClipboardList size={32} className="mb-2 opacity-30" />
            <p className="text-xs">No PGE workflows yet</p>
          </div>
        ) : (
          tree.map((project) => {
            const projKey = `proj:${project.projectPath}`;
            const projCollapsed = collapsed[projKey] ?? false;
            return (
              <div key={project.projectPath}>
                {/* Project node */}
                <button
                  type="button"
                  onClick={() => toggleCollapse(projKey)}
                  className="flex items-center gap-1 w-full px-2 py-1 text-left hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  title={project.projectPath}
                >
                  <span className="text-[10px] text-gray-400 w-3 shrink-0">
                    {projCollapsed ? '\u25B6' : '\u25BC'}
                  </span>
                  <span className="text-xs font-medium text-gray-600 dark:text-gray-300 truncate">
                    {project.displayName}
                  </span>
                </button>

                {!projCollapsed &&
                  project.sessions.map((session) => {
                    const sessKey = `sess:${session.sessionId}`;
                    const sessCollapsed = collapsed[sessKey] ?? false;
                    return (
                      <div key={session.sessionId}>
                        {/* Session node */}
                        <div className="group flex items-center w-full pl-4 pr-2 py-1">
                          <button
                            type="button"
                            onClick={() => toggleCollapse(sessKey)}
                            className="flex items-center gap-1 flex-1 min-w-0 text-left hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                            title={session.sessionId}
                          >
                            <span className="text-[10px] text-gray-400 w-3 shrink-0">
                              {sessCollapsed ? '\u25B6' : '\u25BC'}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400 font-mono truncate">
                              {session.sessionId.slice(0, 12)}
                            </span>
                          </button>
                          {onNavigateToSession && (
                            <button
                              onClick={() => onNavigateToSession(session.sessionId)}
                              className="p-0.5 rounded text-gray-400 hover:text-blue-500 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors opacity-0 group-hover:opacity-100 shrink-0"
                              title="Go to session"
                            >
                              <ExternalLink size={10} />
                            </button>
                          )}
                        </div>

                        {!sessCollapsed &&
                          session.featureLists.map((fl) => {
                            const isSelected = selectedFL === fl.id;
                            return (
                              <button
                                key={fl.id}
                                type="button"
                                onClick={() => onSelectFL(fl.id)}
                                className={`flex items-center gap-1.5 w-full pl-8 pr-2 py-1 text-left transition-colors ${
                                  isSelected
                                    ? 'bg-blue-600/20 border-l-2 border-blue-500'
                                    : 'hover:bg-gray-100 dark:hover:bg-gray-800 border-l-2 border-transparent'
                                }`}
                                title={fl.description || fl.id}
                              >
                                <span className="text-xs text-gray-600 dark:text-gray-300 truncate">
                                  {fl.name || fl.id.slice(0, 14)}
                                </span>
                                <span className="text-[10px] text-gray-400 dark:text-gray-500 shrink-0 ml-auto">
                                  {fl.stats.completed}/{fl.stats.total} {flStatusIcon(fl.stats)}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    );
                  })}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Detail Panel (right panel) ──

function DetailPanel({
  featureListId,
  onNavigateToSession,
}: {
  featureListId: string;
  onNavigateToSession?: (sessionId: string) => void;
}) {
  const { t } = useTranslation('chat');
  const [activeTab, setActiveTab] = useState<HarnessTab>('features');
  const {
    featureList,
    featureStats,
    cycleSummary,
    reports,
    events,
    sessions,
    dependencies,
    sessionMetrics,
    isLoading,
    hasData,
    refresh,
  } = useHarnessData(featureListId);

  // Auto-poll every 10 s
  useEffect(() => {
    const id = setInterval(() => {
      if (!isLoading) {
        refresh();
      }
    }, 10_000);
    return () => clearInterval(id);
  }, [isLoading, refresh]);

  const tabs: { key: HarnessTab; label: string }[] = [
    { key: 'features', label: t('harness.features', 'Features') },
    { key: 'dependencies', label: t('harness.dependencies', 'Dependencies') },
    { key: 'matrix', label: t('harness.matrix', 'Matrix') },
    { key: 'reports', label: t('harness.reports', 'Reports') },
    { key: 'timeline', label: t('harness.timeline', 'Timeline') },
    { key: 'sessions', label: t('harness.sessions', 'Sessions') },
    { key: 'metrics', label: t('harness.metrics', 'Metrics') },
  ];

  return (
    <div className="flex flex-col h-full flex-1 min-w-0">
      {/* Header: two rows — name+time / description, tabs on right of first row */}
      <div className="flex flex-col px-3 py-2 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">
                {featureList?.name || featureListId}
              </span>
              {featureList && (
                <span className="text-[10px] text-gray-400 dark:text-gray-500 shrink-0">
                  {timeAgo(featureList.createdAt)}
                </span>
              )}
            </div>
            {featureList?.description && (
              <p
                className="text-[11px] text-gray-500 dark:text-gray-400 truncate"
                title={featureList.description}
              >
                {featureList.description}
              </p>
            )}
          </div>
          <div className="flex items-center gap-0.5 bg-gray-200 dark:bg-gray-700 rounded p-0.5 ml-auto shrink-0">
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
      </div>

      {/* Tab content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {isLoading && !hasData ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 size={24} className="animate-spin text-gray-400" />
          </div>
        ) : !hasData ? (
          <div className="flex flex-col items-center justify-center h-full">
            <ClipboardList size={48} className="mb-3 text-gray-300 dark:text-gray-600" />
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {t('harness.noData', 'No harness data')}
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'features' && (
              <FeaturesTab
                items={featureList?.items ?? []}
                stats={featureStats}
                featureList={featureList ?? null}
                t={t}
              />
            )}
            {activeTab === 'reports' && (
              <ReportsTab reports={reports} cycleSummary={cycleSummary} sessions={sessions} />
            )}
            {activeTab === 'timeline' && <TimelineTab events={events} />}
            {activeTab === 'dependencies' && (
              <div className="h-full" style={{ minHeight: 300 }}>
                <DependencyGraph
                  items={featureList?.items ?? []}
                  dependencies={dependencies}
                  emptyMessage={t('harness.dependenciesEmpty', 'No dependencies defined')}
                  emptyHint={t(
                    'harness.dependenciesEmptyHint',
                    'Dependencies are created by the Planner during PGE orchestration'
                  )}
                />
              </div>
            )}
            {activeTab === 'matrix' && (
              <div className="h-full" style={{ minHeight: 300 }}>
                <DependencyMatrix
                  items={featureList?.items ?? []}
                  dependencies={dependencies}
                  emptyMessage={t('harness.dependenciesEmpty', 'No dependencies defined')}
                  emptyHint={t(
                    'harness.dependenciesEmptyHint',
                    'Dependencies are created by the Planner during PGE orchestration'
                  )}
                />
              </div>
            )}
            {activeTab === 'sessions' && (
              <SessionsTab sessions={sessions} onNavigateToSession={onNavigateToSession} />
            )}
            {activeTab === 'metrics' && <MetricsSection metrics={sessionMetrics} />}
          </>
        )}
      </div>
    </div>
  );
}

// ── Empty State (right panel when nothing selected) ──

function EmptyDetailPanel() {
  return (
    <div className="flex flex-col items-center justify-center h-full flex-1 min-w-0 text-gray-400 dark:text-gray-500">
      <ClipboardList size={48} className="mb-3 opacity-30" />
      <p className="text-sm">Select a Feature List to view details</p>
    </div>
  );
}

// ── Main Component ──

const FloatingHarness: React.FC<FloatingHarnessProps> = ({
  onClose,
  visible = true,
  currentMainSessionId,
  onNavigateToSession,
}) => {
  const { t } = useTranslation('chat');
  const [selectedFL, setSelectedFL] = useState<string | null>(null);
  const [isLinkedToSession, setIsLinkedToSession] = useState(
    () => localStorage.getItem('harnessLinkToSession') === 'true'
  );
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
  useEffect(() => {
    localStorage.setItem('harnessLinkToSession', String(isLinkedToSession));
  }, [isLinkedToSession]);

  // Reset selected FL when linked session changes
  useEffect(() => {
    if (isLinkedToSession) {
      setSelectedFL(null);
    }
  }, [isLinkedToSession, currentMainSessionId]);

  const windowRef = useRef<HTMLDivElement>(null);

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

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
              {t('fab.harness', 'PGE Workbench')}
            </span>
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={() => setIsLinkedToSession((v) => !v)}
            className={`p-1.5 rounded transition-colors ${
              isLinkedToSession
                ? 'bg-blue-500/20 text-blue-500 hover:bg-blue-500/30'
                : 'hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white'
            }`}
            title={
              isLinkedToSession
                ? t('harness.unlinkSession', 'Unlink from current session')
                : t('harness.linkSession', 'Link to current session')
            }
          >
            <Link2 size={14} />
          </button>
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

      {/* Content: two-panel layout */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 overflow-hidden flex">
          <TreeNavigation
            selectedFL={selectedFL}
            onSelectFL={setSelectedFL}
            linkedSessionId={isLinkedToSession ? (currentMainSessionId ?? null) : null}
            onNavigateToSession={onNavigateToSession}
          />
          {selectedFL ? (
            <DetailPanel featureListId={selectedFL} onNavigateToSession={onNavigateToSession} />
          ) : (
            <EmptyDetailPanel />
          )}
        </div>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('fab.harness', 'PGE Workbench')} — {t('harness.minimized', 'minimized')}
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

export default FloatingHarness;
