import { Loader2 } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';
import { formatBytes } from '@/hooks/useMemoryDebug';

import type { GCResult, HeapSnapshotResult } from '@/hooks/useMemoryDebug';

interface GCTabProps {
  gcResult: GCResult | null;
  snapshotResult: HeapSnapshotResult | null;
  gcLoading: boolean;
  snapshotLoading: boolean;
  error: string | null;
  onTriggerGC: () => void;
  onTakeSnapshot: () => void;
}

function CompareRow({
  label,
  before,
  after,
  freed,
  text,
  textSecondary,
}: {
  label: string;
  before: number;
  after: number;
  freed: number;
  text: string;
  textSecondary: string;
}) {
  return (
    <tr>
      <td style={{ padding: '4px 8px', color: text }}>{label}</td>
      <td style={{ padding: '4px 8px', color: textSecondary, textAlign: 'right' }}>
        {formatBytes(before)}
      </td>
      <td style={{ padding: '4px 8px', color: textSecondary, textAlign: 'right' }}>
        {formatBytes(after)}
      </td>
      <td
        style={{
          padding: '4px 8px',
          textAlign: 'right',
          color: freed > 0 ? '#4ec9b0' : freed < 0 ? '#f44747' : textSecondary,
        }}
      >
        {freed > 0 ? '+' : ''}
        {formatBytes(freed)}
      </td>
    </tr>
  );
}

const GCTab: React.FC<GCTabProps> = ({
  gcResult,
  snapshotResult,
  gcLoading,
  snapshotLoading,
  error,
  onTriggerGC,
  onTakeSnapshot,
}) => {
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        buttonBg: '#374151',
        cardBg: '#1f2937',
        loadingBg: '#1f2937',
        errorBg: '#2d2020',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        buttonBg: '#e0e0e0',
        cardBg: '#f8f9fa',
        loadingBg: '#f0f0f0',
        errorBg: '#fff0f0',
      };

  const btnStyle: React.CSSProperties = {
    padding: '6px 16px',
    background: colors.buttonBg,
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
        gap: 16,
        overflow: 'auto',
        height: '100%',
      }}
    >
      {/* GC Section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h3 style={{ fontSize: 13, color: colors.text, margin: 0 }}>
            {t('debug.gc.garbageCollection')}
          </h3>
          <button
            onClick={onTriggerGC}
            disabled={gcLoading}
            style={{
              ...btnStyle,
              background: gcLoading ? colors.loadingBg : '#007acc',
              color: gcLoading ? colors.textSecondary : '#ffffff',
            }}
          >
            {gcLoading && <Loader2 size={12} className="animate-spin" />}
            {t('debug.gc.triggerGC')}
          </button>
        </div>

        {gcResult && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
                <th style={{ padding: '4px 8px', textAlign: 'left', color: colors.textSecondary }}>
                  {t('debug.gc.metric')}
                </th>
                <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                  {t('debug.gc.before')}
                </th>
                <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                  {t('debug.gc.after')}
                </th>
                <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                  {t('debug.gc.freed')}
                </th>
              </tr>
            </thead>
            <tbody>
              <CompareRow
                label="RSS"
                before={gcResult.before.rss}
                after={gcResult.after.rss}
                freed={gcResult.freed.rss}
                text={colors.text}
                textSecondary={colors.textSecondary}
              />
              <CompareRow
                label={t('debug.gc.heapUsed')}
                before={gcResult.before.heapUsed}
                after={gcResult.after.heapUsed}
                freed={gcResult.freed.heapUsed}
                text={colors.text}
                textSecondary={colors.textSecondary}
              />
              <CompareRow
                label={t('debug.gc.heapTotal')}
                before={gcResult.before.heapTotal}
                after={gcResult.after.heapTotal}
                freed={gcResult.freed.heapTotal}
                text={colors.text}
                textSecondary={colors.textSecondary}
              />
            </tbody>
          </table>
        )}
      </div>

      {/* Heap Snapshot Section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h3 style={{ fontSize: 13, color: colors.text, margin: 0 }}>
            {t('debug.gc.heapSnapshot')}
          </h3>
          <button
            onClick={onTakeSnapshot}
            disabled={snapshotLoading}
            style={{
              ...btnStyle,
              background: snapshotLoading ? colors.loadingBg : colors.buttonBg,
              color: snapshotLoading ? colors.textSecondary : colors.text,
            }}
          >
            {snapshotLoading && <Loader2 size={12} className="animate-spin" />}
            {t('debug.gc.takeSnapshot')}
          </button>
        </div>

        {snapshotResult && (
          <div
            style={{
              fontSize: 12,
              color: colors.text,
              background: colors.cardBg,
              padding: 8,
              borderRadius: 2,
            }}
          >
            <div>
              <span style={{ color: colors.textSecondary }}>{t('debug.gc.file')} </span>
              <span style={{ color: '#569cd6' }}>{snapshotResult.filename}</span>
            </div>
            <div>
              <span style={{ color: colors.textSecondary }}>{t('debug.gc.size')} </span>
              <span style={{ color: '#569cd6' }}>{formatBytes(snapshotResult.size)}</span>
            </div>
            <div>
              <span style={{ color: colors.textSecondary }}>{t('debug.gc.path')} </span>
              <span style={{ color: colors.textSecondary, fontSize: 10 }}>
                {snapshotResult.path}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div
          style={{
            fontSize: 12,
            color: '#f44747',
            background: colors.errorBg,
            padding: 8,
            borderRadius: 2,
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
};

export default GCTab;
