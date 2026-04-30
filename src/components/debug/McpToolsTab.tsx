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

type TimeRange = 'today' | '7d' | '30d' | 'all';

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

// ── Component ─────────────────────────────────────────────────────────

const McpToolsTab: React.FC = () => {
  const { t } = useTranslation('chat');
  const { isDarkMode } = useTheme();
  const [data, setData] = useState<McpToolsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<TimeRange>('7d');

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.mcpTools.ranges.today'), value: 'today' },
    { label: t('debug.mcpTools.ranges.7d'), value: '7d' },
    { label: t('debug.mcpTools.ranges.30d'), value: '30d' },
    { label: t('debug.mcpTools.ranges.all'), value: 'all' },
  ];

  const colors = isDarkMode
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

  return (
    <div className="h-full overflow-auto p-4">
      {/* Header with range selector */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span
            className="text-[10px] uppercase tracking-wider font-semibold"
            style={{ color: colors.textSecondary }}
          >
            {t('debug.mcpTools.title')}
          </span>
          {data && (
            <span className="text-[10px]" style={{ color: colors.textSecondary }}>
              ({data.meta.totalCalls} {t('debug.mcpTools.calls')}, {data.stats.length}{' '}
              {t('debug.mcpTools.tools')})
            </span>
          )}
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

      {/* Loading state */}
      {loading && (
        <div className="text-center py-8" style={{ color: colors.textSecondary }}>
          {t('debug.mcpTools.loading')}
        </div>
      )}

      {/* Empty state */}
      {!loading && data && data.stats.length === 0 && (
        <div className="text-center py-8" style={{ color: colors.textSecondary }}>
          {t('debug.mcpTools.noData')}
        </div>
      )}

      {/* Stats table */}
      {!loading && data && data.stats.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]" style={{ color: colors.text }}>
            <thead>
              <tr style={{ backgroundColor: colors.headerBg }}>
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
              {data.stats.map((tool) => (
                <tr key={tool.toolName} className="hover:bg-gray-800/30 transition-colors">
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
      )}
    </div>
  );
};

export default McpToolsTab;
