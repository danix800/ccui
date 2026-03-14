import { Loader2 } from 'lucide-react';
import React from 'react';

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

const btnBase: React.CSSProperties = {
  padding: '6px 12px',
  color: '#d4d4d4',
  border: 'none',
  borderRadius: 2,
  cursor: 'pointer',
  fontSize: 12,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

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
              background: running === s.id ? '#007acc' : '#3c3c3c',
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
          style={{ ...btnBase, background: '#007acc', opacity: running !== null ? 0.5 : 1 }}
        >
          {running !== null && <Loader2 size={12} className="animate-spin" />}
          Run All
        </button>
        {results.length > 0 && (
          <button
            onClick={onClear}
            style={{ ...btnBase, background: '#3c3c3c', marginLeft: 'auto' }}
          >
            Clear
          </button>
        )}
      </div>

      {/* Results */}
      {results.length === 0 ? (
        <div style={{ color: '#808080', fontSize: 12 }}>
          Run a stress test scenario to see memory impact.
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #3c3c3c' }}>
              <th style={{ padding: '4px 8px', textAlign: 'left', color: '#808080' }}>Scenario</th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>
                RSS Delta
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>
                Heap Delta
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>Duration</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={i} style={{ borderBottom: '1px solid #2d2d2d' }}>
                <td style={{ padding: '4px 8px', color: '#d4d4d4' }}>
                  {SCENARIOS.find((s) => s.id === r.scenario)?.label ?? r.scenario}
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'right' }}>
                  <DeltaValue bytes={r.delta.rss} />
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'right' }}>
                  <DeltaValue bytes={r.delta.heapUsed} />
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>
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
