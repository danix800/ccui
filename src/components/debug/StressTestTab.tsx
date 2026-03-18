import { Loader2 } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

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
  const { t } = useTranslation('chat');

  const scenarios = [
    {
      id: 'burst-http',
      label: t('debug.stress.scenarios.burstHttp'),
      desc: t('debug.stress.scenarios.burstHttpDesc'),
    },
    {
      id: 'ws-churn',
      label: t('debug.stress.scenarios.wsChurn'),
      desc: t('debug.stress.scenarios.wsChurnDesc'),
    },
    {
      id: 'hammer',
      label: t('debug.stress.scenarios.hammer'),
      desc: t('debug.stress.scenarios.hammerDesc'),
    },
  ];

  const scenarioLabelMap: Record<string, string> = {};
  for (const s of scenarios) {
    scenarioLabelMap[s.id] = s.label;
  }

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
        {scenarios.map((s) => (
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
          {t('debug.stress.runAll')}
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
            {t('debug.stress.clear')}
          </button>
        )}
      </div>

      {/* Results */}
      {results.length === 0 ? (
        <div style={{ color: colors.textSecondary, fontSize: 12 }}>
          {t('debug.stress.emptyHint')}
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
              <th style={{ padding: '4px 8px', textAlign: 'left', color: colors.textSecondary }}>
                {t('debug.stress.scenario')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                {t('debug.stress.rssDelta')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                {t('debug.stress.heapDelta')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                {t('debug.stress.duration')}
              </th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={i} style={{ borderBottom: `1px solid ${colors.rowBorder}` }}>
                <td style={{ padding: '4px 8px', color: colors.text }}>
                  {scenarioLabelMap[r.scenario] ?? r.scenario}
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
