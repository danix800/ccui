import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('PerformanceTab');

// ── Types ────────────────────────────────────────────────────────────
interface ResponseMetricRow {
  id: number;
  session_id: string;
  model: string;
  ttft_ms: number;
  tps: number;
  total_latency_ms: number;
  output_tokens: number;
  input_tokens: number;
  created_at: string;
}

interface MetricsSummary {
  totalQueries: number;
  avgTtftMs: number;
  avgTps: number;
  avgLatencyMs: number;
  p95TtftMs: number;
  byModel: Record<string, { avgTtftMs: number; avgTps: number; count: number }>;
}

type TimeRange = 'today' | '7d' | '30d' | 'all';

// ── Helpers ──────────────────────────────────────────────────────────
function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtTps(tps: number): string {
  return `${Math.round(tps)} tok/s`;
}

function shortModel(model: string): string {
  return model
    .replace('claude-', '')
    .replace(/-\d{8}$/, '')
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getDateRange(range: TimeRange): { from?: string; to?: string } {
  if (range === 'all') return {};
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (range === 'today') return { from: to, to };
  const d = new Date(now);
  d.setDate(d.getDate() - (range === '7d' ? 7 : 30));
  return { from: d.toISOString().slice(0, 10), to };
}

// ── Component ────────────────────────────────────────────────────────
const PerformanceTab: React.FC = () => {
  const { t } = useTranslation('chat');
  const [range, setRange] = useState<TimeRange>('30d');
  const [summary, setSummary] = useState<MetricsSummary | null>(null);
  const [recentMetrics, setRecentMetrics] = useState<ResponseMetricRow[]>([]);
  const [loading, setLoading] = useState(true);

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.performance.ranges.today'), value: 'today' },
    { label: t('debug.performance.ranges.7d'), value: '7d' },
    { label: t('debug.performance.ranges.30d'), value: '30d' },
    { label: t('debug.performance.ranges.all'), value: 'all' },
  ];

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const dateRange = getDateRange(range);
      const params = new URLSearchParams();
      if (dateRange.from) params.set('from', dateRange.from);
      if (dateRange.to) params.set('to', dateRange.to);

      const [summaryRes, recentRes] = await Promise.all([
        authenticatedFetch(`/api/internal/response-metrics/summary?${params}`),
        authenticatedFetch(`/api/internal/response-metrics/recent?${params}&limit=20`),
      ]);

      if (summaryRes.ok) {
        const data = (await summaryRes.json()) as MetricsSummary;
        setSummary(data);
      }
      if (recentRes.ok) {
        const data = (await recentRes.json()) as { metrics: ResponseMetricRow[] };
        setRecentMetrics(data.metrics);
      }
    } catch (err) {
      log.error('Failed to fetch performance metrics', { err });
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  return (
    <div className="flex flex-col gap-3 text-sm h-full overflow-y-auto p-2">
      {/* Range selector */}
      <div className="flex items-center gap-1">
        {ranges.map((r) => (
          <button
            key={r.value}
            onClick={() => setRange(r.value)}
            className={`px-2 py-0.5 rounded text-xs transition-colors ${
              range === r.value
                ? 'bg-violet-600 text-white'
                : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
            }`}
          >
            {r.label}
          </button>
        ))}
        <button
          onClick={() => void fetchData()}
          className="ml-auto px-2 py-0.5 rounded text-xs bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600"
        >
          {t('debug.performance.refresh')}
        </button>
      </div>

      {loading && <div className="text-gray-500 text-xs">{t('debug.performance.loading')}</div>}

      {!loading && summary && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded border border-gray-200 dark:border-gray-700 p-2">
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {t('debug.performance.queries')}
              </div>
              <div className="text-lg font-semibold text-gray-900 dark:text-white">
                {summary.totalQueries}
              </div>
            </div>
            <div className="rounded border border-gray-200 dark:border-gray-700 p-2">
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {t('debug.performance.avgTtft')}
              </div>
              <div className="text-lg font-semibold text-violet-600 dark:text-violet-400">
                {fmtMs(summary.avgTtftMs)}
              </div>
            </div>
            <div className="rounded border border-gray-200 dark:border-gray-700 p-2">
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {t('debug.performance.avgTps')}
              </div>
              <div className="text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                {fmtTps(summary.avgTps)}
              </div>
            </div>
            <div className="rounded border border-gray-200 dark:border-gray-700 p-2">
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {t('debug.performance.p95Ttft')}
              </div>
              <div className="text-lg font-semibold text-amber-600 dark:text-amber-400">
                {fmtMs(summary.p95TtftMs)}
              </div>
            </div>
          </div>

          {/* By-model breakdown */}
          {Object.keys(summary.byModel).length > 0 && (
            <div>
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('debug.performance.byModel')}
              </div>
              <div className="space-y-1">
                {Object.entries(summary.byModel).map(([model, stats]) => (
                  <div
                    key={model}
                    className="flex items-center justify-between text-xs rounded bg-gray-100 dark:bg-gray-800 px-2 py-1"
                  >
                    <span className="font-medium text-gray-700 dark:text-gray-300">
                      {shortModel(model)}
                    </span>
                    <span className="text-gray-500 dark:text-gray-400">
                      TTFT {fmtMs(stats.avgTtftMs)} · {fmtTps(stats.avgTps)} ·{' '}
                      {t('debug.performance.queriesCount', { count: stats.count })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent metrics table */}
          {recentMetrics.length > 0 && (
            <div>
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('debug.performance.recentQueries')}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                      <th className="py-1 pr-2">{t('debug.performance.colTime')}</th>
                      <th className="py-1 pr-2">{t('debug.performance.colModel')}</th>
                      <th className="py-1 pr-2">{t('debug.performance.colTtft')}</th>
                      <th className="py-1 pr-2">{t('debug.performance.colTps')}</th>
                      <th className="py-1 pr-2">{t('debug.performance.colLatency')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentMetrics.map((row) => (
                      <tr key={row.id} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1 pr-2 text-gray-500 dark:text-gray-400">
                          {new Date(row.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-1 pr-2 text-gray-700 dark:text-gray-300">
                          {shortModel(row.model)}
                        </td>
                        <td className="py-1 pr-2 text-violet-600 dark:text-violet-400">
                          {fmtMs(row.ttft_ms)}
                        </td>
                        <td className="py-1 pr-2 text-emerald-600 dark:text-emerald-400">
                          {row.tps > 0 ? fmtTps(row.tps) : '—'}
                        </td>
                        <td className="py-1 pr-2 text-gray-700 dark:text-gray-300">
                          {fmtMs(row.total_latency_ms)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {!loading && !summary && (
        <div className="text-gray-500 text-xs">{t('debug.performance.noData')}</div>
      )}
    </div>
  );
};

export default PerformanceTab;
