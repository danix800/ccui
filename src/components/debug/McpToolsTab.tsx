import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('McpToolsTab');

// ── Types ────────────────────────────────────────────────────────────

interface ToolStats {
  toolName: string;
  callCount: number;
  avgBytes: number;
  medianBytes: number;
  p90Bytes: number;
  maxBytes: number;
  totalBytes: number;
}

interface McpToolsData {
  stats: ToolStats[];
  meta: {
    totalCalls: number;
    totalFiles: number;
    from: string | null;
    to: string | null;
  };
}

interface ActionStats {
  action: string;
  callCount: number;
  errorCount: number;
  errorRate: number;
  avgBytes: number;
  medianBytes: number;
  p90Bytes: number;
  maxBytes: number;
  totalBytes: number;
}

interface ActionStatsData {
  stats: ActionStats[];
  meta: { totalCalls: number; days: number };
}

type TimeRange = 'today' | '7d' | '30d' | 'all';
type SubTab = 'raw' | 'ccui';

// ── Utilities ─────────────────────────────────────────────────────────

function getDateRange(range: TimeRange): { from?: string; to?: string } {
  if (range === 'all') return {};
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (range === 'today') return { from: to, to };
  const d = new Date(now);
  d.setDate(d.getDate() - (range === '7d' ? 7 : 30));
  return { from: d.toISOString().slice(0, 10), to };
}

function getDaysFromRange(range: TimeRange): number {
  if (range === 'today') return 1;
  if (range === '7d') return 7;
  if (range === '30d') return 30;
  return 365;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Strip 'mcp__' prefix and convert double-underscore to slash for display.
 * Special-case the facade tool to show a friendlier name. */
function shortToolName(name: string): string {
  // Facade tool: show as "ccui (facade)" since all actions are aggregated
  if (name === 'mcp__claude-code-ui__ccui_action') {
    return 'claude-code-ui (facade)';
  }
  const stripped = name.replace(/^mcp__/, '');
  return stripped.replace(/__/g, '/');
}

// ── Sub-tab: Raw MCP Calls ───────────────────────────────────────────

const RawMcpView: React.FC<{
  range: TimeRange;
  colors: ReturnType<typeof useColors>;
}> = ({ range, colors }) => {
  const { t } = useTranslation('chat');
  const [data, setData] = useState<McpToolsData | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async (timeRange: TimeRange) => {
    setLoading(true);
    try {
      const dateParams = getDateRange(timeRange);
      const qs = new URLSearchParams();
      if (dateParams.from) qs.set('from', dateParams.from);
      if (dateParams.to) qs.set('to', dateParams.to);

      const res = await authenticatedFetch(`/api/internal/mcp-tools/stats?${qs.toString()}`);
      if (res.ok) {
        setData(await res.json());
      }
    } catch (err) {
      log.error('Failed to fetch MCP tools stats', { err });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(range);
  }, [range, fetchData]);

  if (loading) {
    return (
      <div className="text-center py-8" style={{ color: colors.textSecondary }}>
        {t('debug.mcpTools.loading')}
      </div>
    );
  }

  if (data && data.stats.length === 0) {
    return (
      <div className="text-center py-8" style={{ color: colors.textSecondary }}>
        {t('debug.mcpTools.noData')}
      </div>
    );
  }

  if (!data) return null;

  return (
    <>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[10px]" style={{ color: colors.textSecondary }}>
          ({data.meta.totalCalls} {t('debug.mcpTools.calls')}, {data.stats.length}{' '}
          {t('debug.mcpTools.tools')})
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]" style={{ color: colors.text }}>
          <thead>
            <tr style={{ backgroundColor: colors.headerBg }}>
              <th
                className="text-right px-2 py-1.5 font-medium w-8"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                #
              </th>
              <th
                className="text-left px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colTool')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colCalls')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colAvg')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colMedian')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colP90')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colMax')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colTotal')}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.stats.map((tool, idx) => (
              <tr key={tool.toolName} className="hover:bg-gray-800/30 transition-colors">
                <td
                  className="text-right px-2 py-1.5 tabular-nums w-8"
                  style={{
                    borderBottom: `1px solid ${colors.border}`,
                    color: colors.textSecondary,
                  }}
                >
                  {idx + 1}
                </td>
                <td
                  className="px-2 py-1.5 font-mono truncate max-w-[200px]"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                  title={tool.toolName}
                >
                  {shortToolName(tool.toolName)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {tool.callCount}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(tool.avgBytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(tool.medianBytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(tool.p90Bytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(tool.maxBytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums font-semibold"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(tool.totalBytes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

// ── Sub-tab: CCUI Action Stats ───────────────────────────────────────

const CcuiActionView: React.FC<{
  range: TimeRange;
  colors: ReturnType<typeof useColors>;
}> = ({ range, colors }) => {
  const { t } = useTranslation('chat');
  const [data, setData] = useState<ActionStatsData | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async (timeRange: TimeRange) => {
    setLoading(true);
    try {
      const days = getDaysFromRange(timeRange);
      const res = await authenticatedFetch(`/api/internal/action-usage/stats?days=${days}`);
      if (res.ok) {
        setData(await res.json());
      }
    } catch (err) {
      log.error('Failed to fetch CCUI action stats', { err });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(range);
  }, [range, fetchData]);

  if (loading) {
    return (
      <div className="text-center py-8" style={{ color: colors.textSecondary }}>
        {t('debug.mcpTools.loading')}
      </div>
    );
  }

  if (data && data.stats.length === 0) {
    return (
      <div className="text-center py-8" style={{ color: colors.textSecondary }}>
        {t('debug.mcpTools.noData')}
      </div>
    );
  }

  if (!data) return null;

  return (
    <>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[10px]" style={{ color: colors.textSecondary }}>
          ({data.meta.totalCalls} {t('debug.mcpTools.calls')}, {data.stats.length}{' '}
          {t('debug.mcpTools.actions')})
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]" style={{ color: colors.text }}>
          <thead>
            <tr style={{ backgroundColor: colors.headerBg }}>
              <th
                className="text-right px-2 py-1.5 font-medium w-8"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                #
              </th>
              <th
                className="text-left px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colAction')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colCalls')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colErrors')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colErrorRate')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colAvg')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colMedian')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colP90')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colMax')}
              </th>
              <th
                className="text-right px-2 py-1.5 font-medium"
                style={{ borderBottom: `1px solid ${colors.border}` }}
              >
                {t('debug.mcpTools.colTotal')}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.stats.map((item, idx) => (
              <tr key={item.action} className="hover:bg-gray-800/30 transition-colors">
                <td
                  className="text-right px-2 py-1.5 tabular-nums w-8"
                  style={{
                    borderBottom: `1px solid ${colors.border}`,
                    color: colors.textSecondary,
                  }}
                >
                  {idx + 1}
                </td>
                <td
                  className="px-2 py-1.5 font-mono truncate max-w-[200px]"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                  title={item.action}
                >
                  {item.action}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {item.callCount}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {item.errorCount}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {(item.errorRate * 100).toFixed(1)}%
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(item.avgBytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(item.medianBytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(item.p90Bytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(item.maxBytes)}
                </td>
                <td
                  className="text-right px-2 py-1.5 tabular-nums font-semibold"
                  style={{ borderBottom: `1px solid ${colors.border}` }}
                >
                  {formatBytes(item.totalBytes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

// ── Color hook ────────────────────────────────────────────────────────

function useColors() {
  const { isDarkMode } = useTheme();
  return isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        headerBg: '#1f2937',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        headerBg: '#f3f4f6',
      };
}

// ── Main Component ───────────────────────────────────────────────────

const McpToolsTab: React.FC = () => {
  const { t } = useTranslation('chat');
  const colors = useColors();
  const [range, setRange] = useState<TimeRange>('7d');
  const [subTab, setSubTab] = useState<SubTab>('raw');

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.mcpTools.ranges.today'), value: 'today' },
    { label: t('debug.mcpTools.ranges.7d'), value: '7d' },
    { label: t('debug.mcpTools.ranges.30d'), value: '30d' },
    { label: t('debug.mcpTools.ranges.all'), value: 'all' },
  ];

  const subTabs: { label: string; value: SubTab }[] = [
    { label: t('debug.mcpTools.tabRawMcp'), value: 'raw' },
    { label: t('debug.mcpTools.tabCcuiAction'), value: 'ccui' },
  ];

  return (
    <div className="h-full overflow-auto p-4">
      {/* Header with sub-tab selector and range selector */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <span
            className="text-[10px] uppercase tracking-wider font-semibold"
            style={{ color: colors.textSecondary }}
          >
            {t('debug.mcpTools.title')}
          </span>
          {/* Sub-tab switcher */}
          <div className="flex gap-0.5 rounded bg-gray-800/40 p-0.5">
            {subTabs.map((tab) => (
              <button
                key={tab.value}
                onClick={() => setSubTab(tab.value)}
                className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
                  subTab === tab.value
                    ? 'bg-gray-600 text-white'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-1">
          {ranges.map((r) => (
            <button
              key={r.value}
              onClick={() => setRange(r.value)}
              className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
                range === r.value
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {subTab === 'raw' && <RawMcpView range={range} colors={colors} />}
      {subTab === 'ccui' && <CcuiActionView range={range} colors={colors} />}
    </div>
  );
};

export default McpToolsTab;
