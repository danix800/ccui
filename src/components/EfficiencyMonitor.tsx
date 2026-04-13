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
                {t('memory.efficiency.guide.extraction')}
              </h5>
              <p>{t('memory.efficiency.guide.extractionDesc')}</p>
            </div>
            <div>
              <h5 className="font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
                {t('memory.efficiency.guide.confidence')}
              </h5>
              <p>{t('memory.efficiency.guide.confidenceDesc')}</p>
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

      {/* Section 3: Extraction (conditional) */}
      {data.extraction &&
        (data.extraction.totalExtracted > 0 ||
          data.extraction.sessionsProcessed > 0 ||
          data.extraction.pendingSessions > 0) && (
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
