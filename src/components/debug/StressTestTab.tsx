import { Loader2 } from 'lucide-react';
import React from 'react';

import { useTheme } from '@/contexts/useTheme';
import { formatBytes } from '@/hooks/useMemoryDebug';

import type { StressTestResult } from '@/hooks/useMemoryDebug';

interface StressTestTabProps {
  results: StressTestResult[];
  running: string | null;
  onRunScenario: (scenario: string) => void;
  onRunAll: () => void;
  onClear: () => void;
}

const SCENARIOS = [
  { id: 'burst-http', label: 'Burst HTTP', desc: '50 concurrent GET requests' },
  { id: 'ws-churn', label: 'WS Churn', desc: '20 WebSocket open/close cycles' },
  { id: 'hammer', label: 'Hammer', desc: '100 rapid sequential requests' },
];

function DeltaValue({ bytes }: { bytes: number }) {
  const color = bytes > 0 ? '#f44747' : bytes < 0 ? '#4ec9b0' : '#808080';
  const sign = bytes > 0 ? '+' : '';
  return (
    <span style={{ color }}>
      {sign}
      {formatBytes(bytes)}
    </span>
  );
}

const StressTestTab: React.FC<StressTestTabProps> = ({
  results,
  running,
  onRunScenario,
  onRunAll,
  onClear,
}) => {
  const { isDarkMode } = useTheme();

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        rowBorder: '#1f2937',
        buttonBg: '#374151',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        rowBorder: '#ebebeb',
        buttonBg: '#e0e0e0',
      };

  const btnBase: React.CSSProperties = {
    padding: '6px 12px',
    color: colors.text,
    border: 'none',
    borderRadius: 2,
    cursor: 'pointer',
    fontSize: 12,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
  };

  return (
    <div
      style={{
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        overflow: 'auto',
        height: '100%',
      }}
    >
      {/* Scenario buttons */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            onClick={() => onRunScenario(s.id)}
            disabled={running !== null}
            title={s.desc}
            style={{
              ...btnBase,
              background: running === s.id ? '#007acc' : colors.buttonBg,
              color: running === s.id ? '#ffffff' : colors.text,
              opacity: running !== null && running !== s.id ? 0.5 : 1,
            }}
          >
            {running === s.id && <Loader2 size={12} className="animate-spin" />}
            {s.label}
          </button>
        ))}
        <button
          onClick={onRunAll}
          disabled={running !== null}
          style={{
            ...btnBase,
            background: '#007acc',
            color: '#ffffff',
            opacity: running !== null ? 0.5 : 1,
          }}
        >
          {running !== null && <Loader2 size={12} className="animate-spin" />}
          Run All
        </button>
        {results.length > 0 && (
          <button
            onClick={onClear}
            style={{
              ...btnBase,
              background: colors.buttonBg,
              color: colors.text,
              marginLeft: 'auto',
            }}
          >
            Clear
          </button>
        )}
      </div>

      {/* Results */}
      {results.length === 0 ? (
        <div style={{ color: colors.textSecondary, fontSize: 12 }}>
          Run a stress test scenario to see memory impact.
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
              <th style={{ padding: '4px 8px', textAlign: 'left', color: colors.textSecondary }}>
                Scenario
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                RSS Delta
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                Heap Delta
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                Duration
              </th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={i} style={{ borderBottom: `1px solid ${colors.rowBorder}` }}>
                <td style={{ padding: '4px 8px', color: colors.text }}>
                  {SCENARIOS.find((s) => s.id === r.scenario)?.label ?? r.scenario}
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'right' }}>
                  <DeltaValue bytes={r.delta.rss} />
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'right' }}>
                  <DeltaValue bytes={r.delta.heapUsed} />
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                  {r.duration}ms
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default StressTestTab;
