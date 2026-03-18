import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';

import { useTheme } from '@/contexts/useTheme';
import { formatBytes, formatUptime } from '@/hooks/useMemoryDebug';

import type { MemorySnapshot, MemorySample, RefreshInterval } from '@/hooks/useMemoryDebug';

interface MemoryTabProps {
  snapshot: MemorySnapshot | null;
  samples: MemorySample[];
  refreshInterval: RefreshInterval;
  setRefreshInterval: (v: RefreshInterval) => void;
  onRefresh: () => void;
}

const INTERVAL_VALUES: RefreshInterval[] = [0, 5, 10, 30];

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

const chartData = (samples: MemorySample[]) =>
  samples.map((s) => ({
    time: new Date(s.timestamp).toLocaleTimeString(),
    RSS: +(s.rss / 1024 / 1024).toFixed(1),
    'Heap Used': +(s.heapUsed / 1024 / 1024).toFixed(1),
    'Heap Total': +(s.heapTotal / 1024 / 1024).toFixed(1),
  }));

/**
 * Measures a container element via callback ref + ResizeObserver.
 * Using a callback ref (useState setter) ensures the effect re-runs
 * when the DOM node mounts, even after a conditional render.
 */
function useContainerSize() {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    if (!node) return;
    const update = () => {
      const { width, height } = node.getBoundingClientRect();
      const w = Math.floor(width);
      const h = Math.floor(height);
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);

  return { ref: setNode, ...size };
}

const MemoryTab: React.FC<MemoryTabProps> = ({
  snapshot,
  samples,
  refreshInterval,
  setRefreshInterval,
  onRefresh,
}) => {
  const { ref: chartRef, width: chartW, height: chartH } = useContainerSize();
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        buttonBg: '#374151',
        tooltipBg: '#1f2937',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        buttonBg: '#e0e0e0',
        tooltipBg: '#ffffff',
      };

  if (!snapshot) {
    return (
      <div style={{ padding: 16, color: colors.textSecondary }}>{t('debug.memory.loading')}</div>
    );
  }

  const { processMemory, uptime } = snapshot;
  const data = chartData(samples);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8, padding: 8 }}>
      {/* Stats row */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <StatCard
          label={t('debug.memory.rss')}
          value={formatBytes(processMemory.rss)}
          isDarkMode={isDarkMode}
        />
        <StatCard
          label={t('debug.memory.heapUsed')}
          value={formatBytes(processMemory.heapUsed)}
          isDarkMode={isDarkMode}
        />
        <StatCard
          label={t('debug.memory.heapTotal')}
          value={formatBytes(processMemory.heapTotal)}
          isDarkMode={isDarkMode}
        />
        <StatCard
          label={t('debug.memory.uptime')}
          value={formatUptime(uptime)}
          isDarkMode={isDarkMode}
        />
      </div>

      {/* Chart */}
      <div ref={chartRef} style={{ flex: 1, minHeight: 150 }}>
        {chartW > 0 && chartH > 0 && (
          <LineChart
            width={chartW}
            height={chartH}
            data={data}
            margin={{ top: 4, right: 8, left: 0, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 10, fill: colors.textSecondary }}
              stroke={colors.border}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fontSize: 10, fill: colors.textSecondary }}
              stroke={colors.border}
              unit=" MB"
              width={60}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: colors.tooltipBg,
                border: `1px solid ${colors.border}`,
                borderRadius: 2,
                fontSize: 12,
                color: colors.text,
              }}
            />
            <Line type="monotone" dataKey="RSS" stroke="#f44747" dot={false} strokeWidth={1.5} />
            <Line
              type="monotone"
              dataKey="Heap Used"
              stroke="#4ec9b0"
              dot={false}
              strokeWidth={1.5}
            />
            <Line
              type="monotone"
              dataKey="Heap Total"
              stroke="#569cd6"
              dot={false}
              strokeWidth={1.5}
            />
          </LineChart>
        )}
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <span style={{ color: colors.textSecondary }}>{t('debug.memory.autoRefresh')}</span>
        {INTERVAL_VALUES.map((iv) => (
          <button
            key={iv}
            onClick={() => setRefreshInterval(iv)}
            style={{
              padding: '2px 8px',
              background: refreshInterval === iv ? '#007acc' : colors.buttonBg,
              color: refreshInterval === iv ? '#ffffff' : colors.text,
              border: 'none',
              borderRadius: 2,
              cursor: 'pointer',
              fontSize: 11,
            }}
          >
            {iv === 0 ? t('debug.memory.off') : `${iv}s`}
          </button>
        ))}
        <button
          onClick={onRefresh}
          style={{
            marginLeft: 'auto',
            padding: '2px 10px',
            background: colors.buttonBg,
            color: colors.text,
            border: 'none',
            borderRadius: 2,
            cursor: 'pointer',
            fontSize: 11,
          }}
        >
          {t('debug.memory.refreshNow')}
        </button>
      </div>
    </div>
  );
};

export default MemoryTab;
