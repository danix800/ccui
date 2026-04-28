import React, { useCallback, useState } from 'react';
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
import { useContextEfficiency } from '@/hooks/useContextEfficiency';
import { createLogger } from '@/utils/logger';

import type {
  SegmentDetail,
  SegmentsResponse,
  SessionOverview,
} from '@/hooks/useContextEfficiency';

const _log = createLogger('ContextTab');

// ── Types ──────────────────────────────────────────────────────────────────

type TimeRange = '1d' | '7d' | '30d' | 'all';

function rangeToDays(range: TimeRange): number {
  switch (range) {
    case '1d':
      return 1;
    case '7d':
      return 7;
    case '30d':
      return 30;
    case 'all':
      return 365;
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function truncateId(id: string): string {
  if (id.length <= 16) return id;
  return id.slice(0, 8) + '\u2026' + id.slice(-4);
}

// ── Component ──────────────────────────────────────────────────────────────

const ContextTab: React.FC = () => {
  const [range, setRange] = useState<TimeRange>('7d');
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const [segmentData, setSegmentData] = useState<SegmentsResponse | null>(null);
  const [segmentLoading, setSegmentLoading] = useState(false);
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');

  const days = rangeToDays(range);
  const { trends, sessions, isLoading, error, nextRefreshIn, refresh, fetchSegments } =
    useContextEfficiency(days, true);

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        cardBg: '#1f2937',
        red: '#ef4444',
        orange: '#f97316',
        green: '#22c55e',
        blue: '#569cd6',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        cardBg: '#f8f9fa',
        red: '#dc2626',
        orange: '#ea580c',
        green: '#16a34a',
        blue: '#2563eb',
      };

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.context.ranges.1d'), value: '1d' },
    { label: t('debug.context.ranges.7d'), value: '7d' },
    { label: t('debug.context.ranges.30d'), value: '30d' },
    { label: t('debug.context.ranges.all'), value: 'all' },
  ];

  const handleSessionClick = useCallback(
    async (sessionId: string) => {
      if (expandedSession === sessionId) {
        setExpandedSession(null);
        setSegmentData(null);
        return;
      }
      setExpandedSession(sessionId);
      setSegmentLoading(true);
      const data = await fetchSegments(sessionId);
      setSegmentData(data);
      setSegmentLoading(false);
    },
    [expandedSession, fetchSegments]
  );

  const trendColor = (trend: string) => {
    if (trend === 'degrading') return colors.red;
    if (trend === 'improving') return colors.green;
    return colors.textSecondary;
  };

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

  const summary = trends?.summary;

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
        {!isLoading && (
          <div
            style={{
              marginLeft: 'auto',
              fontSize: 10,
              color: colors.textSecondary,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>{t('debug.context.refreshIn', { seconds: nextRefreshIn })}</span>
            <button
              onClick={refresh}
              style={{
                background: 'transparent',
                border: 'none',
                color: colors.blue,
                cursor: 'pointer',
                fontSize: 10,
                fontFamily: 'inherit',
              }}
            >
              {t('debug.context.refresh')}
            </button>
          </div>
        )}
      </div>

      {/* Scrollable content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '6px 10px', minHeight: 0 }}>
        {isLoading && !trends ? (
          <div
            style={{
              color: colors.textSecondary,
              fontSize: 11,
              padding: '20px 0',
              textAlign: 'center',
            }}
          >
            {t('debug.context.loading')}
          </div>
        ) : error ? (
          <div style={{ color: colors.red, fontSize: 11, padding: '20px 0', textAlign: 'center' }}>
            {error}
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
            {t('debug.context.noData')}
          </div>
        ) : (
          <>
            {/* Metric Cards — 2 rows x 3 columns */}
            <div style={sectionTitle}>{t('debug.context.overview')}</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.context.msgsPerSegment')}
                </div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.avgMessagesPerSegment}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.context.compactionsTotal')}
                </div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.totalCompactions}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.context.cacheHitRate')}
                </div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {pct(summary.avgCacheHitRate)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.context.sessions')}
                </div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.totalSessions}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.context.avgInputPerTurn')}
                </div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {trends?.timeline.length
                    ? fmt(
                        trends.timeline.reduce((s, item) => s + item.avgInputTokensPerTurn, 0) /
                          trends.timeline.length
                      )
                    : '0'}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>
                  {t('debug.context.trend')}
                </div>
                <div style={{ fontSize: 14, color: trendColor(summary.trend), fontWeight: 600 }}>
                  {t(`debug.context.trendValue.${summary.trend}`)}
                </div>
              </div>
            </div>

            {/* Trend Chart */}
            {trends?.timeline && trends.timeline.length >= 2 && (
              <>
                <div style={sectionTitle}>{t('debug.context.trendChart')}</div>
                <ResponsiveContainer width="100%" height={140}>
                  <LineChart
                    data={trends.timeline}
                    margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                  >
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
                      tickFormatter={(v: number) => pct(v)}
                      width={44}
                    />
                    {/* Hidden axis for avgMessagesPerSegment — prevents it from being
                        crushed to near-zero when sharing the left axis with avgInputTokensPerTurn
                        (which is ~350× larger in magnitude). */}
                    <YAxis yAxisId="msgs" hide />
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
                      yAxisId="msgs"
                      type="monotone"
                      dataKey="avgMessagesPerSegment"
                      name={t('debug.context.msgsPerSegment')}
                      stroke="#569cd6"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cacheHitRate"
                      name={t('debug.context.cacheHitRate')}
                      stroke="#4ec9b0"
                      strokeWidth={1.5}
                      dot={false}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avgInputTokensPerTurn"
                      name={t('debug.context.avgInputPerTurn')}
                      stroke="#ce9178"
                      strokeWidth={1}
                      strokeDasharray="4 2"
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </>
            )}

            {/* Diagnosis Panel */}
            {summary.trend === 'degrading' && summary.degradationSignals && (
              <div
                style={{
                  marginTop: 12,
                  padding: '8px 10px',
                  background: isDarkMode ? '#422006' : '#fef3c7',
                  border: `1px solid ${isDarkMode ? '#92400e' : '#f59e0b'}`,
                  borderRadius: 4,
                  fontSize: 11,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4, color: colors.orange }}>
                  {t('debug.context.degradationWarning')}
                </div>
                <ul style={{ margin: 0, paddingLeft: 16 }}>
                  {summary.degradationSignals.map((sig, i) => (
                    <li key={i} style={{ color: colors.text, marginBottom: 2 }}>
                      {t(`debug.context.signal.${sig.metric}`, {
                        direction: sig.direction,
                        change: sig.changePercent,
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Session Table */}
            {sessions && sessions.sessions.length > 0 && (
              <>
                <div style={sectionTitle}>{t('debug.context.sessionTable')}</div>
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
                      gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr',
                      padding: '4px 8px',
                      fontSize: 9,
                      color: colors.textSecondary,
                      borderBottom: `1px solid ${colors.border}`,
                    }}
                  >
                    <span>{t('debug.context.colSession')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colCompactions')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colMsgsPerSeg')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colInputPerTurn')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colCacheHit')}</span>
                  </div>
                  {/* Rows */}
                  {sessions.sessions.map((s: SessionOverview) => (
                    <React.Fragment key={s.sessionId}>
                      <div
                        onClick={() => handleSessionClick(s.sessionId)}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr',
                          padding: '4px 8px',
                          fontSize: 11,
                          cursor: 'pointer',
                          borderBottom:
                            expandedSession === s.sessionId ? 'none' : `1px solid ${colors.border}`,
                          background:
                            expandedSession === s.sessionId
                              ? isDarkMode
                                ? '#374151'
                                : '#e5e7eb'
                              : 'transparent',
                        }}
                      >
                        <span
                          style={{
                            color: colors.blue,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {truncateId(s.sessionId)}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {s.compactionCount}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {s.avgMessagesPerSegment}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {fmt(s.avgInputTokensPerTurn)}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {pct(s.cacheHitRate)}
                        </span>
                      </div>
                      {/* Expanded segment detail */}
                      {expandedSession === s.sessionId && (
                        <div
                          style={{
                            padding: '6px 12px 8px',
                            borderBottom: `1px solid ${colors.border}`,
                            background: isDarkMode ? '#374151' : '#e5e7eb',
                          }}
                        >
                          {segmentLoading ? (
                            <div style={{ fontSize: 10, color: colors.textSecondary }}>
                              {t('debug.context.loading')}
                            </div>
                          ) : segmentData?.segments.length === 0 ? (
                            <div style={{ fontSize: 10, color: colors.textSecondary }}>
                              {t('debug.context.noSegments')}
                            </div>
                          ) : (
                            segmentData?.segments.map((seg: SegmentDetail) => (
                              <div
                                key={seg.segmentIndex}
                                style={{
                                  marginBottom: 6,
                                  fontSize: 10,
                                  color: colors.text,
                                }}
                              >
                                <div style={{ fontWeight: 600, marginBottom: 2 }}>
                                  Segment #{seg.segmentIndex}: {seg.turnCount} turns,{' '}
                                  {seg.messageCount} messages
                                </div>
                                <div style={{ paddingLeft: 12, color: colors.textSecondary }}>
                                  {t('debug.context.fileRead')}: {seg.attribution.fileReadTurns}{' '}
                                  turns (
                                  {seg.attribution.fileReadTokens > 0 && seg.totalInputTokens > 0
                                    ? Math.round(
                                        (seg.attribution.fileReadTokens / seg.totalInputTokens) *
                                          100
                                      )
                                    : 0}
                                  % tokens)
                                </div>
                                <div style={{ paddingLeft: 12, color: colors.textSecondary }}>
                                  {t('debug.context.agentCall')}: {seg.attribution.agentCallTurns}{' '}
                                  turns (
                                  {seg.attribution.agentCallTokens > 0 && seg.totalInputTokens > 0
                                    ? Math.round(
                                        (seg.attribution.agentCallTokens / seg.totalInputTokens) *
                                          100
                                      )
                                    : 0}
                                  % tokens)
                                </div>
                                {seg.topTurns.length > 0 && (
                                  <div
                                    style={{
                                      paddingLeft: 12,
                                      color: colors.textSecondary,
                                      marginTop: 2,
                                    }}
                                  >
                                    Top turn: #{seg.topTurns[0].turnIndex} &mdash;{' '}
                                    {fmt(seg.topTurns[0].inputTokens)} input
                                    {seg.topTurns[0].hasFileRead ? ' (file read)' : ''}
                                    {seg.topTurns[0].hasAgentCall ? ' (agent)' : ''}
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </React.Fragment>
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

export default ContextTab;
