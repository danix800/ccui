import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface TokenTrendEntry {
  date: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

interface TokenTrendChartProps {
  data: TokenTrendEntry[];
  isDarkMode: boolean;
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

interface TooltipPayloadItem {
  name: string;
  value: number;
  color: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  isDarkMode: boolean;
}

const SERIES = [
  { key: 'inputTokens', label: 'Input', color: '#60a5fa' },
  { key: 'outputTokens', label: 'Output', color: '#a78bfa' },
  { key: 'cacheReadTokens', label: 'Cache Read', color: '#34d399' },
  { key: 'cacheCreationTokens', label: 'Cache Write', color: '#fb923c' },
];

function CustomTooltip({ active, payload, label, isDarkMode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const total = payload.reduce((sum, item) => sum + (item.value || 0), 0);

  return (
    <div
      style={{
        background: isDarkMode ? '#1f2937' : '#ffffff',
        border: `1px solid ${isDarkMode ? '#374151' : '#d0d0d0'}`,
        borderRadius: 4,
        padding: '6px 10px',
        fontSize: 11,
        minWidth: 130,
      }}
    >
      <div style={{ color: isDarkMode ? '#9ca3af' : '#666', marginBottom: 4 }}>{label}</div>
      {payload.map((item) => (
        <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ color: item.color }}>{item.name}</span>
          <span style={{ color: isDarkMode ? '#e5e7eb' : '#1e1e1e' }}>
            {fmt(item.value)}
            {total > 0 && (
              <span style={{ color: isDarkMode ? '#6b7280' : '#9ca3af', marginLeft: 4 }}>
                {Math.round((item.value / total) * 100)}%
              </span>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

const TokenTrendChart: React.FC<TokenTrendChartProps> = ({ data, isDarkMode }) => {
  const axisColor = isDarkMode ? '#6b7280' : '#9ca3af';
  const gridColor = isDarkMode ? '#374151' : '#e5e7eb';

  return (
    <ResponsiveContainer width="100%" height={160}>
      <AreaChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {SERIES.map((s) => (
            <linearGradient key={s.key} id={`grad_${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={s.color} stopOpacity={0.5} />
              <stop offset="95%" stopColor={s.color} stopOpacity={0.1} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 9, fill: axisColor }}
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          tick={{ fontSize: 9, fill: axisColor }}
          tickLine={false}
          axisLine={false}
          tickFormatter={fmt}
          width={36}
        />
        <Tooltip content={<CustomTooltip isDarkMode={isDarkMode} />} />
        {SERIES.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stackId="1"
            stroke={s.color}
            strokeWidth={1.5}
            fill={`url(#grad_${s.key})`}
            dot={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
};

export default TokenTrendChart;
