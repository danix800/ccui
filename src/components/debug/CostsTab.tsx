import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import CostTrendChart from '@/components/debug/CostTrendChart';
import TokenTrendChart from '@/components/debug/TokenTrendChart';
import { useTheme } from '@/contexts/useTheme';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('CostsTab');

// ── Types ────────────────────────────────────────────────────────────
interface HistoryData {
  from: string;
  to: string;
  totalTokens: number;
  totalCostUsd: number;
  totalRequests: number;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalCacheReadTokens?: number;
  totalCacheCreationTokens?: number;
  byModel?: Record<string, { tokens: number; costUsd: number }>;
  timeline?: {
    date: string;
    totalTokens: number;
    costUsd: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
    requestCount: number;
  }[];
}

type TimeRange = 'today' | '7d' | '30d' | 'all';

// ── Helpers ──────────────────────────────────────────────────────────
function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function fmtCost(usd: number): string {
  if (usd === 0) return '$0.00';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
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

function shortModel(model: string): string {
  return model
    .replace('claude-', '')
    .replace(/-\d{8}$/, '')
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// ── Reusable stat card (matches MemoryTab) ──────────────────────────
function StatCard({
  label,
  value,
  isDarkMode,
}: {
  label: string;
  value: string;
  isDarkMode: boolean;
}) {
  return (
    <div
      style={{
        padding: '6px 10px',
        background: isDarkMode ? '#1f2937' : '#f0f0f0',
        borderRadius: 2,
      }}
    >
      <div
        style={{
          fontSize: 10,
          color: isDarkMode ? '#9ca3af' : '#666666',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 14, color: '#569cd6', fontWeight: 600 }}>{value}</div>
    </div>
  );
}

// ── Component ────────────────────────────────────────────────────────
const CostsTab: React.FC = () => {
  const [range, setRange] = useState<TimeRange>('30d');
  const [data, setData] = useState<HistoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.costs.ranges.today'), value: 'today' },
    { label: t('debug.costs.ranges.7d'), value: '7d' },
    { label: t('debug.costs.ranges.30d'), value: '30d' },
    { label: t('debug.costs.ranges.all'), value: 'all' },
  ];

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        cardBg: '#1f2937',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        cardBg: '#f8f9fa',
      };

  const fetchData = useCallback(async (timeRange: TimeRange) => {
    setLoading(true);
    try {
      const dateParams = getDateRange(timeRange);
      const qs = new URLSearchParams();
      if (dateParams.from) qs.set('from', dateParams.from);
      if (dateParams.to) qs.set('to', dateParams.to);
      qs.set('groupBy', timeRange === 'all' ? 'month' : 'day');

      const res = await authenticatedFetch(`/api/internal/token-usage/history?${qs.toString()}`);
      if (res.ok) {
        setData(await res.json());
      }
    } catch (err) {
      log.error('fetch error', { err });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(range);
  }, [range, fetchData]);

  const sectionTitle: React.CSSProperties = {
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: 6,
    marginTop: 14,
  };

  const rowStyle: React.CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '3px 0',
    fontSize: 12,
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Time range selector */}
      <div
        style={{
          display: 'flex',
          gap: 0,
          padding: '6px 10px',
          borderBottom: `1px solid ${colors.border}`,
          flexShrink: 0,
        }}
      >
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

      {/* Scrollable content */}
      <div
        style={{
          flex: 1,
          overflow: 'hidden',
          padding: '6px 10px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {loading ? (
          <div
            style={{
              color: colors.textSecondary,
              fontSize: 11,
              padding: '20px 0',
              textAlign: 'center',
            }}
          >
            {t('debug.costs.loading')}
          </div>
        ) : !data ? (
          <div
            style={{
              color: colors.textSecondary,
              fontSize: 11,
              padding: '20px 0',
              textAlign: 'center',
            }}
          >
            {t('debug.costs.noData')}
          </div>
        ) : (
          <>
            {/* Overview cards */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <StatCard
                label={t('debug.costs.totalCost')}
                value={fmtCost(data.totalCostUsd)}
                isDarkMode={isDarkMode}
              />
              <StatCard
                label={t('debug.costs.totalTokens')}
                value={fmt(data.totalTokens)}
                isDarkMode={isDarkMode}
              />
              <StatCard
                label={t('debug.costs.requests')}
                value={String(data.totalRequests)}
                isDarkMode={isDarkMode}
              />
            </div>

            {/* Cost Trend Chart */}
            {data.timeline && data.timeline.length >= 2 && (
              <>
                <div style={sectionTitle}>{t('debug.costs.costTrend')}</div>
                <CostTrendChart data={data.timeline} isDarkMode={isDarkMode} />
              </>
            )}

            {/* Token Trend Chart */}
            {data.timeline && data.timeline.length >= 2 && (
              <>
                <div style={sectionTitle}>{t('debug.costs.tokenTrend')}</div>
                <TokenTrendChart data={data.timeline} isDarkMode={isDarkMode} />
              </>
            )}

            {/* Token Breakdown */}
            {(data.totalInputTokens != null || data.totalOutputTokens != null) && (
              <>
                <div style={sectionTitle}>{t('debug.costs.tokenBreakdown')}</div>
                <div style={{ background: colors.cardBg, borderRadius: 2, padding: '4px 8px' }}>
                  {data.totalInputTokens != null && (
                    <div style={rowStyle}>
                      <span style={{ color: colors.textSecondary }}>{t('debug.costs.input')}</span>
                      <span style={{ color: colors.text }}>{fmt(data.totalInputTokens)}</span>
                    </div>
                  )}
                  {data.totalOutputTokens != null && (
                    <div style={rowStyle}>
                      <span style={{ color: colors.textSecondary }}>{t('debug.costs.output')}</span>
                      <span style={{ color: colors.text }}>{fmt(data.totalOutputTokens)}</span>
                    </div>
                  )}
                  {data.totalCacheReadTokens != null && data.totalCacheReadTokens > 0 && (
                    <div style={rowStyle}>
                      <span style={{ color: colors.textSecondary }}>
                        {t('debug.costs.cacheRead')}
                      </span>
                      <span style={{ color: colors.text }}>{fmt(data.totalCacheReadTokens)}</span>
                    </div>
                  )}
                  {data.totalCacheCreationTokens != null && data.totalCacheCreationTokens > 0 && (
                    <div style={rowStyle}>
                      <span style={{ color: colors.textSecondary }}>
                        {t('debug.costs.cacheWrite')}
                      </span>
                      <span style={{ color: colors.text }}>
                        {fmt(data.totalCacheCreationTokens)}
                      </span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* By Model */}
            {data.byModel && Object.keys(data.byModel).length > 0 && (
              <>
                <div style={sectionTitle}>{t('debug.costs.byModel')}</div>
                <div style={{ background: colors.cardBg, borderRadius: 2, padding: '4px 8px' }}>
                  {Object.entries(data.byModel).map(([model, d]) => (
                    <div key={model} style={rowStyle}>
                      <span style={{ color: colors.text }}>{shortModel(model)}</span>
                      <span>
                        <span style={{ color: colors.textSecondary, marginRight: 8 }}>
                          {fmt(d.tokens)}
                        </span>
                        <span style={{ color: '#4ec9b0' }}>{fmtCost(d.costUsd)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Timeline */}
            {data.timeline && data.timeline.length > 0 && (
              <>
                <div style={sectionTitle}>{t('debug.costs.timeline')}</div>
                <div
                  style={{
                    background: colors.cardBg,
                    borderRadius: 2,
                    padding: '4px 8px',
                    flex: 1,
                    overflow: 'auto',
                    minHeight: 0,
                  }}
                >
                  {data.timeline.map((entry) => (
                    <div key={entry.date} style={rowStyle}>
                      <span style={{ color: colors.textSecondary }}>{entry.date}</span>
                      <span>
                        <span style={{ color: colors.textSecondary, marginRight: 8 }}>
                          {fmt(entry.totalTokens)}
                        </span>
                        <span style={{ color: colors.text }}>{fmtCost(entry.costUsd)}</span>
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

export default CostsTab;
