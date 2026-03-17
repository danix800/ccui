import React, { useCallback, useEffect, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';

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
  timeline?: { date: string; totalTokens: number; costUsd: number }[];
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

const RANGES: { label: string; value: TimeRange }[] = [
  { label: 'Today', value: 'today' },
  { label: '7d', value: '7d' },
  { label: '30d', value: '30d' },
  { label: 'All', value: 'all' },
];

// ── Reusable stat card (matches MemoryTab) ──────────────────────────
function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ padding: '6px 10px', background: '#252526', borderRadius: 2 }}>
      <div style={{ fontSize: 10, color: '#808080', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: 14, color: '#569cd6', fontWeight: 600 }}>{value}</div>
    </div>
  );
}

// ── Component ────────────────────────────────────────────────────────
const CostsTab: React.FC = () => {
  const [range, setRange] = useState<TimeRange>('30d');
  const [data, setData] = useState<HistoryData | null>(null);
  const [loading, setLoading] = useState(true);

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
      console.error('[CostsTab] fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(range);
  }, [range, fetchData]);

  const sectionTitle: React.CSSProperties = {
    fontSize: 10,
    color: '#808080',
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
          borderBottom: '1px solid #3c3c3c',
          flexShrink: 0,
        }}
      >
        {RANGES.map((r) => (
          <button
            key={r.value}
            onClick={() => setRange(r.value)}
            style={{
              padding: '3px 10px',
              background: range === r.value ? '#007acc' : 'transparent',
              color: range === r.value ? '#fff' : '#808080',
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
      <div style={{ flex: 1, overflow: 'auto', padding: '6px 10px' }}>
        {loading ? (
          <div style={{ color: '#808080', fontSize: 11, padding: '20px 0', textAlign: 'center' }}>
            Loading...
          </div>
        ) : !data ? (
          <div style={{ color: '#808080', fontSize: 11, padding: '20px 0', textAlign: 'center' }}>
            No usage data
          </div>
        ) : (
          <>
            {/* Overview cards */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <StatCard label="Total Cost" value={fmtCost(data.totalCostUsd)} />
              <StatCard label="Total Tokens" value={fmt(data.totalTokens)} />
              <StatCard label="Requests" value={String(data.totalRequests)} />
            </div>

            {/* Token Breakdown */}
            {(data.totalInputTokens != null || data.totalOutputTokens != null) && (
              <>
                <div style={sectionTitle}>Token Breakdown</div>
                <div style={{ background: '#252526', borderRadius: 2, padding: '4px 8px' }}>
                  {data.totalInputTokens != null && (
                    <div style={rowStyle}>
                      <span style={{ color: '#808080' }}>Input</span>
                      <span style={{ color: '#d4d4d4' }}>{fmt(data.totalInputTokens)}</span>
                    </div>
                  )}
                  {data.totalOutputTokens != null && (
                    <div style={rowStyle}>
                      <span style={{ color: '#808080' }}>Output</span>
                      <span style={{ color: '#d4d4d4' }}>{fmt(data.totalOutputTokens)}</span>
                    </div>
                  )}
                  {data.totalCacheReadTokens != null && data.totalCacheReadTokens > 0 && (
                    <div style={rowStyle}>
                      <span style={{ color: '#808080' }}>Cache Read</span>
                      <span style={{ color: '#d4d4d4' }}>{fmt(data.totalCacheReadTokens)}</span>
                    </div>
                  )}
                  {data.totalCacheCreationTokens != null && data.totalCacheCreationTokens > 0 && (
                    <div style={rowStyle}>
                      <span style={{ color: '#808080' }}>Cache Write</span>
                      <span style={{ color: '#d4d4d4' }}>{fmt(data.totalCacheCreationTokens)}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* By Model */}
            {data.byModel && Object.keys(data.byModel).length > 0 && (
              <>
                <div style={sectionTitle}>By Model</div>
                <div style={{ background: '#252526', borderRadius: 2, padding: '4px 8px' }}>
                  {Object.entries(data.byModel).map(([model, d]) => (
                    <div key={model} style={rowStyle}>
                      <span style={{ color: '#d4d4d4' }}>{shortModel(model)}</span>
                      <span>
                        <span style={{ color: '#808080', marginRight: 8 }}>{fmt(d.tokens)}</span>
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
                <div style={sectionTitle}>Timeline</div>
                <div
                  style={{
                    background: '#252526',
                    borderRadius: 2,
                    padding: '4px 8px',
                    maxHeight: 160,
                    overflow: 'auto',
                  }}
                >
                  {data.timeline.map((entry) => (
                    <div key={entry.date} style={rowStyle}>
                      <span style={{ color: '#808080' }}>{entry.date}</span>
                      <span>
                        <span style={{ color: '#808080', marginRight: 8 }}>
                          {fmt(entry.totalTokens)}
                        </span>
                        <span style={{ color: '#d4d4d4' }}>{fmtCost(entry.costUsd)}</span>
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
