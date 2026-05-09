import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useTheme } from '@/contexts/useTheme';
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

interface TimelinePoint {
  date: string;
  avgTtftMs: number;
  avgTps: number;
  avgLatencyMs: number;
  count: number;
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
  const { isDarkMode } = useTheme();
  const [range, setRange] = useState<TimeRange>('30d');
  const [summary, setSummary] = useState<MetricsSummary | null>(null);
  const [timeline, setTimeline] = useState<TimelinePoint[]>([]);
  const [recentMetrics, setRecentMetrics] = useState<ResponseMetricRow[]>([]);
  const [loading, setLoading] = useState(true);

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        cardBg: '#1f2937',
        violet: '#a78bfa',
        emerald: '#34d399',
        amber: '#fbbf24',
        blue: '#569cd6',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        cardBg: '#f8f9fa',
        violet: '#7c3aed',
        emerald: '#059669',
        amber: '#d97706',
        blue: '#2563eb',
      };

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

      const [summaryRes, recentRes, timelineRes] = await Promise.all([
        authenticatedFetch(`/api/internal/response-metrics/summary?${params}`),
        authenticatedFetch(`/api/internal/response-metrics/recent?${params}&limit=20`),
        authenticatedFetch(`/api/internal/response-metrics/timeline?${params}`),
      ]);

      if (summaryRes.ok) {
        const data = (await summaryRes.json()) as MetricsSummary;
        setSummary(data);
      }
      if (recentRes.ok) {
        const data = (await recentRes.json()) as { metrics: ResponseMetricRow[] };
        setRecentMetrics(data.metrics);
      }
      if (timelineRes.ok) {
        const data = (await timelineRes.json()) as { timeline: TimelinePoint[] };
        setTimeline(
          data.timeline.map((p) => ({
            ...p,
            avgTtftMs: +(p.avgTtftMs / 1000).toFixed(1),
            avgTps: Math.round(p.avgTps),
            avgLatencyMs: +(p.avgLatencyMs / 1000).toFixed(1),
          }))
        );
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

  const sectionTitle: React.CSSProperties = {
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: 6,
    marginTop: 14,
  };

  const cardStyle: React.CSSProperties = {
    background: colors.cardBg,
    borderRadius: 4,
    padding: '8px 10px',
    flex: 1,
    minWidth: 0,
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Time range selector */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '6px 10px',
          borderBottom: `1px solid ${colors.border}`,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: 0 }}>
          {ranges.map((r) => (
            <button
              key={r.value}
              onClick={() => setRange(r.value)}
              style={{
                padding: '3px 10px',
                background: range === r.value ? '#007acc' : 'transparent',
                color: range === r.value ? '#fff' : colors.textSecondary,
                border: 'none',
                borderRadius: 2,
                cursor: 'pointer',
                fontSize: 11,
                fontFamily: 'inherit',
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => void fetchData()}
          style={{
            marginLeft: 'auto',
            background: 'transparent',
            border: 'none',
            color: colors.blue,
            cursor: 'pointer',
            fontSize: 10,
            fontFamily: 'inherit',
          }}
        >
          {t('debug.performance.refresh')}
        </button>
      </div>

      {/* Scrollable content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '6px 10px', minHeight: 0 }}>
        {loading && !summary ? (
          <div
            style={{
              color: colors.textSecondary,
              fontSize: 11,
              padding: '20px 0',
              textAlign: 'center',
            }}
          >
            {t('debug.performance.loading')}
          </div>
        ) : !summary ? (
          <div
            style={{
              color: colors.textSecondary,
              fontSize: 11,
              padding: '20px 0',
              textAlign: 'center',
            }}
          >
            {t('debug.performance.noData')}
          </div>
        ) : (
          <>
            {/* Summary cards */}
            <div style={sectionTitle}>{t('debug.performance.overview')}</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.performance.queries')}
                </div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.totalQueries}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.performance.avgTtft')}
                </div>
                <div style={{ fontSize: 14, color: colors.violet, fontWeight: 600 }}>
                  {fmtMs(summary.avgTtftMs)}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.performance.avgTps')}
                </div>
                <div style={{ fontSize: 14, color: colors.emerald, fontWeight: 600 }}>
                  {fmtTps(summary.avgTps)}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.performance.p95Ttft')}
                </div>
                <div style={{ fontSize: 14, color: colors.amber, fontWeight: 600 }}>
                  {fmtMs(summary.p95TtftMs)}
                </div>
              </div>
            </div>

            {/* By-model breakdown */}
            {Object.keys(summary.byModel).length > 0 && (
              <>
                <div style={sectionTitle}>{t('debug.performance.byModel')}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {Object.entries(summary.byModel).map(([model, stats]) => (
                    <div
                      key={model}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: colors.cardBg,
                        borderRadius: 4,
                        padding: '4px 8px',
                        fontSize: 11,
                      }}
                    >
                      <span style={{ color: colors.text, fontWeight: 500 }}>
                        {shortModel(model)}
                      </span>
                      <span style={{ color: colors.textSecondary }}>
                        TTFT {fmtMs(stats.avgTtftMs)} · {fmtTps(stats.avgTps)} ·{' '}
                        {t('debug.performance.queriesCount', { count: stats.count })}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Trend Chart */}
            {timeline.length >= 2 && (
              <>
                <div style={sectionTitle}>{t('debug.performance.trendChart')}</div>
                <ResponsiveContainer width="100%" height={140}>
                  <LineChart data={timeline} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDarkMode ? '#374151' : '#e5e7eb'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 9, fill: isDarkMode ? '#6b7280' : '#9ca3af' }}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fontSize: 9, fill: isDarkMode ? '#6b7280' : '#9ca3af' }}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 9, fill: isDarkMode ? '#6b7280' : '#9ca3af' }}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    {/* Hidden axis for query count — different magnitude from ms values */}
                    <YAxis yAxisId="count" hide />
                    <Tooltip
                      contentStyle={{
                        background: isDarkMode ? '#1f2937' : '#ffffff',
                        border: `1px solid ${isDarkMode ? '#374151' : '#d0d0d0'}`,
                        borderRadius: 4,
                        fontSize: 11,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avgTtftMs"
                      name={t('debug.performance.trendTtft')}
                      stroke={colors.violet}
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="avgTps"
                      name={t('debug.performance.trendTps')}
                      stroke={colors.emerald}
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avgLatencyMs"
                      name={t('debug.performance.trendLatency')}
                      stroke={colors.amber}
                      strokeWidth={1}
                      strokeDasharray="4 2"
                      dot={false}
                    />
                    <Line
                      yAxisId="count"
                      type="monotone"
                      dataKey="count"
                      name={t('debug.performance.trendCount')}
                      stroke={colors.blue}
                      strokeWidth={1.5}
                      dot={{ r: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </>
            )}

            {/* Recent metrics table */}
            {recentMetrics.length > 0 && (
              <>
                <div style={sectionTitle}>{t('debug.performance.recentQueries')}</div>
                <div
                  style={{
                    background: colors.cardBg,
                    borderRadius: 4,
                    overflow: 'hidden',
                  }}
                >
                  {/* Header */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1.5fr 2fr 1fr 1fr 1fr',
                      padding: '4px 8px',
                      fontSize: 9,
                      color: colors.textSecondary,
                      borderBottom: `1px solid ${colors.border}`,
                    }}
                  >
                    <span>{t('debug.performance.colTime')}</span>
                    <span>{t('debug.performance.colModel')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.performance.colTtft')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.performance.colTps')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.performance.colLatency')}</span>
                  </div>
                  {/* Rows */}
                  {recentMetrics.map((row) => (
                    <div
                      key={row.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1.5fr 2fr 1fr 1fr 1fr',
                        padding: '4px 8px',
                        fontSize: 11,
                        borderBottom: `1px solid ${colors.border}`,
                      }}
                    >
                      <span style={{ color: colors.textSecondary }}>
                        {new Date(row.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span style={{ color: colors.text }}>{shortModel(row.model)}</span>
                      <span style={{ textAlign: 'right', color: colors.violet }}>
                        {fmtMs(row.ttft_ms)}
                      </span>
                      <span style={{ textAlign: 'right', color: colors.emerald }}>
                        {row.tps > 0 ? fmtTps(row.tps) : '—'}
                      </span>
                      <span style={{ textAlign: 'right', color: colors.text }}>
                        {fmtMs(row.total_latency_ms)}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default PerformanceTab;
