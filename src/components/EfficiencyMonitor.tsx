import { Info, Loader2, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { useObservability } from '@/hooks/useObservability';

import type { ObservabilityData } from '@/hooks/useObservability';

// ── Helpers ────────────────────────────────────────────────────────────────

function rateColor(value: number, greenBelow: boolean, thresholds: [number, number]): string {
  const [good, warn] = thresholds;
  if (greenBelow) {
    if (value < good) return 'text-green-600 dark:text-green-400';
    if (value < warn) return 'text-yellow-600 dark:text-yellow-400';
    return 'text-red-600 dark:text-red-400';
  }
  // greenAbove
  if (value > good) return 'text-green-600 dark:text-green-400';
  if (value > warn) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
}

function formatTimeAgo(
  iso: string,
  t: (key: string, opts?: Record<string, unknown>) => string
): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return t('memory.efficiency.timeAgo.justNow');
  if (minutes < 60) return t('memory.efficiency.timeAgo.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('memory.efficiency.timeAgo.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  return t('memory.efficiency.timeAgo.daysAgo', { count: days });
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function extractCategory(key: string): string {
  return key.replace('score_threshold_', '');
}

// ── Sub-sections ───────────────────────────────────────────────────────────

function InjectionCards({ data, t }: { data: ObservabilityData; t: (k: string) => string }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.ftsHitRate, false, [0.7, 0.4])}`}
        >
          {(data.injection.ftsHitRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.ftsHitRate')}
        </div>
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.fallbackRate, true, [0.2, 0.5])}`}
        >
          {(data.injection.fallbackRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.fallbackRate')}
        </div>
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.emptyRate, true, [0.1, 0.3])}`}
        >
          {(data.injection.emptyRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.emptyRate')}
        </div>
      </div>
      <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
        <div
          className={`text-lg font-bold ${rateColor(data.injection.filterRate, true, [0.3, 0.6])}`}
        >
          {(data.injection.filterRate * 100).toFixed(0)}%
        </div>
        <div className="text-[10px] text-gray-500 dark:text-gray-400">
          {t('memory.efficiency.filterRate')}
        </div>
      </div>
    </div>
  );
}

function FeedbackRow({ data, t }: { data: ObservabilityData; t: (k: string) => string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
      <span className="font-medium">{t('memory.efficiency.relevance')}</span>
      <span className="text-green-600 dark:text-green-400">
        +{data.feedback.relevance.positive}
      </span>
      <span className="text-red-600 dark:text-red-400">-{data.feedback.relevance.negative}</span>
      <span className="mx-1 text-gray-300 dark:text-gray-600">|</span>
      <span className="font-medium">{t('memory.efficiency.quality')}</span>
      <span className="text-green-600 dark:text-green-400">+{data.feedback.quality.positive}</span>
      <span className="text-red-600 dark:text-red-400">-{data.feedback.quality.negative}</span>
      <span className="mx-1 text-gray-300 dark:text-gray-600">|</span>
      <span className="font-medium">{t('memory.efficiency.source')}</span>
      <span>
        {t('memory.efficiency.human')} {data.feedback.bySource.human}
      </span>
      <span>
        · {t('memory.efficiency.agent')} {data.feedback.bySource.agent}
      </span>
    </div>
  );
}

function ThresholdTable({ data, t }: { data: ObservabilityData; t: (k: string) => string }) {
  const thresholds = data.thresholds.filter((th) => th.key !== 'calibration_window');

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
            <th className="text-left py-1 font-medium">{t('memory.efficiency.category')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.currentValue')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.range')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.updatedBy')}</th>
            <th className="text-right py-1 font-medium">{t('memory.efficiency.updatedAt')}</th>
          </tr>
        </thead>
        <tbody>
          {thresholds.map((th) => (
            <tr key={th.key} className="border-b border-gray-100 dark:border-gray-800">
              <td className="py-1 text-gray-700 dark:text-gray-300">{extractCategory(th.key)}</td>
              <td className="py-1 text-right font-mono text-gray-700 dark:text-gray-300">
                {th.value.toFixed(2)}
              </td>
              <td className="py-1 text-right text-gray-400 dark:text-gray-500">
                [{th.minBound ?? '?'} - {th.maxBound ?? '?'}]
              </td>
              <td className="py-1 text-right">
                <span
                  className={
                    th.updatedBy === 'auto'
                      ? 'text-blue-600 dark:text-blue-400 font-medium'
                      : 'text-gray-400 dark:text-gray-500'
                  }
                >
                  {th.updatedBy === 'auto'
                    ? t('memory.efficiency.auto')
                    : t('memory.efficiency.system')}
                </span>
              </td>
              <td className="py-1 text-right text-gray-400 dark:text-gray-500">
                {formatDate(th.updatedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdjustmentsList({
  data,
  t,
}: {
  data: ObservabilityData;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  if (data.recentAdjustments.length === 0) {
    return (
      <p className="text-xs text-gray-400 dark:text-gray-500 italic">
        {t('memory.efficiency.noAdjustments')}
      </p>
    );
  }

  return (
    <div className="space-y-1">
      {data.recentAdjustments.slice(0, 5).map((adj, i) => (
        <div key={i} className="flex items-center justify-between text-xs">
          <span className="text-gray-700 dark:text-gray-300">
            <span className="font-medium">{extractCategory(adj.configKey)}</span>:{' '}
            <span className="font-mono">{adj.oldValue.toFixed(2)}</span>
            {' \u2192 '}
            <span className="font-mono">{adj.newValue.toFixed(2)}</span>
          </span>
          <span className="text-gray-400 dark:text-gray-500 ml-2 shrink-0">
            {formatTimeAgo(adj.timestamp, t)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ── Extraction Section ───────────────────────────────────────────────────────

function ExtractionSection({
  data,
  t,
}: {
  data: NonNullable<ObservabilityData['extraction']>;
  t: (k: string) => string;
}) {
  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-gray-700 dark:text-gray-200">
            {data.totalExtracted}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.totalExtracted')}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div
            className={`text-lg font-bold ${
              data.totalExtracted > 0
                ? rateColor(data.survivalRate, false, [0.6, 0.3])
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {data.totalExtracted > 0
              ? `${(data.survivalRate * 100).toFixed(0)}%`
              : t('memory.efficiency.insufficientData')}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.survivalRate')}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div
            className={`text-lg font-bold ${
              data.totalExtracted > 0
                ? rateColor(data.citationRate, false, [0.5, 0.2])
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {data.totalExtracted > 0
              ? `${(data.citationRate * 100).toFixed(0)}%`
              : t('memory.efficiency.insufficientData')}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.citationRate')}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5 text-center">
          <div
            className={`text-lg font-bold ${
              data.totalExtracted > 0
                ? rateColor(data.avgCurrentConfidence, false, [0.6, 0.4])
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {data.totalExtracted > 0
              ? data.avgCurrentConfidence.toFixed(2)
              : t('memory.efficiency.insufficientData')}
          </div>
          <div className="text-[10px] text-gray-500 dark:text-gray-400">
            {t('memory.efficiency.avgConfidence')}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-gray-600 dark:text-gray-400 mt-1">
        <span>
          {t('memory.efficiency.sessionsProcessed')} {data.sessionsProcessed}{' '}
          {t('memory.efficiency.sessions')}
        </span>
        <span className="text-gray-300 dark:text-gray-600">·</span>
        <span>
          {t('memory.efficiency.sessionsPending')} {data.pendingSessions}{' '}
          {t('memory.efficiency.sessions')}
        </span>
        <span className="text-gray-300 dark:text-gray-600">·</span>
        <span>
          {t('memory.efficiency.dedupSkipRate')}{' '}
          <span className={rateColor(data.dedupSkipRate, true, [0.3, 0.6])}>
            {(data.dedupSkipRate * 100).toFixed(0)}%
          </span>
        </span>
      </div>
    </>
  );
}

// ── Info Tooltip ───────────────────────────────────────────────────────────

function InfoTooltip({ t }: { t: (k: string) => string }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePos = useCallback(() => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const tooltipW = 288; // w-72 = 18rem = 288px
    // Prefer popping right; fall back left if no room
    let left = r.left; // right-side first
    if (left + tooltipW > window.innerWidth - 8) {
      left = r.right - tooltipW; // fall back to left-side
    }
    if (left < 8) left = 8;
    setPos({ top: r.bottom + 4, left });
  }, []);

  const handleEnter = () => {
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

  // Re-enter from tooltip itself (so hovering the tooltip keeps it open)
  const handleTooltipEnter = () => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  // Reposition on scroll/resize while visible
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

  return (
    <>
      <button
        ref={btnRef}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        className="p-0.5 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
      >
        <Info size={13} />
      </button>
      {show &&
        pos &&
        createPortal(
          <div
            ref={tooltipRef}
            onMouseEnter={handleTooltipEnter}
            onMouseLeave={handleLeave}
            className="fixed z-[9999] w-72 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl p-3 text-xs text-gray-600 dark:text-gray-300 space-y-2.5"
            style={{ top: pos.top, left: pos.left }}
          >
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.injection')}
              </h5>
              <p>{t('memory.efficiency.guide.injectionDesc')}</p>
            </div>
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.feedback')}
              </h5>
              <p>{t('memory.efficiency.guide.feedbackDesc')}</p>
            </div>
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.thresholds')}
              </h5>
              <p>{t('memory.efficiency.guide.thresholdsDesc')}</p>
            </div>
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.adjustments')}
              </h5>
              <p>{t('memory.efficiency.guide.adjustmentsDesc')}</p>
            </div>
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.extraction')}
              </h5>
              <p>{t('memory.efficiency.guide.extractionDesc')}</p>
            </div>
            <div className="pt-1 border-t border-gray-100 dark:border-gray-700">
              <p className="text-[10px] text-gray-400 dark:text-gray-500">
                {t('memory.efficiency.guide.colors')}
              </p>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────

interface EfficiencyMonitorProps {
  enabled: boolean;
}

const EfficiencyMonitor: React.FC<EfficiencyMonitorProps> = ({ enabled }) => {
  const { t } = useTranslation('chat');
  const [days, setDays] = useState(7);
  const { data, isLoading, error, nextRefreshIn, refresh } = useObservability(days, enabled);

  if (isLoading && !data) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <Loader2 size={20} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <p className="text-sm text-red-500">{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <p className="text-xs text-gray-400">{t('memory.efficiency.noData')}</p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-3">
      {/* Global controls: day toggle + refresh + info */}
      <div className="flex items-center justify-between">
        <div className="flex rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
          {[7, 30].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-2 py-0.5 text-[10px] transition-colors ${
                days === d
                  ? 'bg-blue-500 text-white'
                  : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {d === 7 ? t('memory.efficiency.days7') : t('memory.efficiency.days30')}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => refresh()}
            className="flex items-center gap-1 px-1 py-0.5 text-[10px] text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            title={t('memory.refresh')}
          >
            <RefreshCw size={10} className={isLoading ? 'animate-spin' : ''} />
            <span>{isLoading ? '...' : `${nextRefreshIn}s`}</span>
          </button>
          <InfoTooltip t={t} />
        </div>
      </div>

      {/* Section 1: Injection metrics */}
      <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
        <div className="flex items-center justify-between mb-1">
          <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            {t('memory.efficiency.guide.injection')}
          </h4>
          <span className="text-[10px] text-gray-400 dark:text-gray-500">
            {data.injection.totalEvents} {t('memory.efficiency.totalEvents')}
            {data.injection.totalEvents > 0 && (
              <span className="ml-1">
                · {t('memory.efficiency.avgInjected')} {data.injection.avgInjectedCount.toFixed(1)}{' '}
                {t('memory.efficiency.entries')}
              </span>
            )}
          </span>
        </div>
        <InjectionCards data={data} t={t} />
      </div>

      {/* Section 2: Feedback distribution */}
      <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
        <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
          {t('memory.efficiency.feedback')}
        </h4>
        <FeedbackRow data={data} t={t} />
      </div>

      {/* Section 2b: Source breakdown */}
      {data.sourceBreakdown && Object.keys(data.sourceBreakdown).length > 0 && (
        <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
          <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
            {t('memory.efficiency.sourceBreakdown')}
          </h4>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
            {Object.entries(data.sourceBreakdown).map(([source, count]) => (
              <span key={source}>
                <span className="font-medium">{source}</span>{' '}
                <span className="text-gray-700 dark:text-gray-300">{count}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Section 3: Threshold status */}
      <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
        <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
          {t('memory.efficiency.thresholds')}
        </h4>
        <ThresholdTable data={data} t={t} />
      </div>

      {/* Section 4: Recent adjustments */}
      <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
        <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
          {t('memory.efficiency.adjustments')}
        </h4>
        <AdjustmentsList data={data} t={t} />
      </div>

      {/* Section 5: Extraction (conditional) */}
      {data.extraction &&
        (data.extraction.totalExtracted > 0 || data.extraction.pendingSessions > 0) && (
          <div className="border-t border-gray-200 dark:border-gray-700 pt-2">
            <h4 className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
              {t('memory.efficiency.extraction')}
            </h4>
            <ExtractionSection data={data.extraction} t={t} />
          </div>
        )}
    </div>
  );
};

export default EfficiencyMonitor;
