import React, { useState, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';

import { formatBytes, formatUptime } from '@/hooks/useMemoryDebug';

import type { MemorySnapshot, MemorySample, RefreshInterval } from '@/hooks/useMemoryDebug';

interface MemoryTabProps {
  snapshot: MemorySnapshot | null;
  samples: MemorySample[];
  refreshInterval: RefreshInterval;
  setRefreshInterval: (v: RefreshInterval) => void;
  onRefresh: () => void;
}

const INTERVALS: { label: string; value: RefreshInterval }[] = [
  { label: 'Off', value: 0 },
  { label: '5s', value: 5 },
  { label: '10s', value: 10 },
  { label: '30s', value: 30 },
];

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ padding: '6px 10px', background: '#252526', borderRadius: 2 }}>
      <div style={{ fontSize: 10, color: '#808080', textTransform: 'uppercase' }}>{label}</div>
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

  if (!snapshot) {
    return <div style={{ padding: 16, color: '#808080' }}>Loading...</div>;
  }

  const { processMemory, uptime } = snapshot;
  const data = chartData(samples);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8, padding: 8 }}>
      {/* Stats row */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <StatCard label="RSS" value={formatBytes(processMemory.rss)} />
        <StatCard label="Heap Used" value={formatBytes(processMemory.heapUsed)} />
        <StatCard label="Heap Total" value={formatBytes(processMemory.heapTotal)} />
        <StatCard label="Uptime" value={formatUptime(uptime)} />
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
            <CartesianGrid strokeDasharray="3 3" stroke="#3c3c3c" />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 10, fill: '#808080' }}
              stroke="#3c3c3c"
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fontSize: 10, fill: '#808080' }}
              stroke="#3c3c3c"
              unit=" MB"
              width={60}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#252526',
                border: '1px solid #3c3c3c',
                borderRadius: 2,
                fontSize: 12,
                color: '#d4d4d4',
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
        <span style={{ color: '#808080' }}>Auto-refresh:</span>
        {INTERVALS.map((iv) => (
          <button
            key={iv.value}
            onClick={() => setRefreshInterval(iv.value)}
            style={{
              padding: '2px 8px',
              background: refreshInterval === iv.value ? '#007acc' : '#3c3c3c',
              color: '#d4d4d4',
              border: 'none',
              borderRadius: 2,
              cursor: 'pointer',
              fontSize: 11,
            }}
          >
            {iv.label}
          </button>
        ))}
        <button
          onClick={onRefresh}
          style={{
            marginLeft: 'auto',
            padding: '2px 10px',
            background: '#3c3c3c',
            color: '#d4d4d4',
            border: 'none',
            borderRadius: 2,
            cursor: 'pointer',
            fontSize: 11,
          }}
        >
          Refresh Now
        </button>
      </div>
    </div>
  );
};

export default MemoryTab;
