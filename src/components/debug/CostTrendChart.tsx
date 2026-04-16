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

interface CostTrendEntry {
  date: string;
  costUsd: number;
}

interface CostTrendChartProps {
  data: CostTrendEntry[];
  isDarkMode: boolean;
}

function fmtCost(usd: number): string {
  if (usd === 0) return '$0.00';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

interface TooltipPayloadItem {
  value: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  isDarkMode: boolean;
}

function CustomTooltip({ active, payload, label, isDarkMode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const cost = payload[0].value;
  return (
    <div
      style={{
        background: isDarkMode ? '#1f2937' : '#ffffff',
        border: `1px solid ${isDarkMode ? '#374151' : '#d0d0d0'}`,
        borderRadius: 4,
        padding: '6px 10px',
        fontSize: 11,
      }}
    >
      <div style={{ color: isDarkMode ? '#9ca3af' : '#666' }}>{label}</div>
      <div style={{ color: '#569cd6', fontWeight: 600 }}>{fmtCost(cost)}</div>
    </div>
  );
}

const CostTrendChart: React.FC<CostTrendChartProps> = ({ data, isDarkMode }) => {
  const axisColor = isDarkMode ? '#6b7280' : '#9ca3af';
  const gridColor = isDarkMode ? '#374151' : '#e5e7eb';

  return (
    <ResponsiveContainer width="100%" height={120}>
      <AreaChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="costGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#569cd6" stopOpacity={0.4} />
            <stop offset="95%" stopColor="#569cd6" stopOpacity={0} />
          </linearGradient>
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
          tickFormatter={(v: number) => (v === 0 ? '$0' : `$${v.toFixed(2)}`)}
          width={40}
        />
        <Tooltip content={<CustomTooltip isDarkMode={isDarkMode} />} />
        <Area
          type="monotone"
          dataKey="costUsd"
          stroke="#569cd6"
          strokeWidth={1.5}
          fill="url(#costGradient)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
};

export default CostTrendChart;
