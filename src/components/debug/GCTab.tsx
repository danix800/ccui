import { Loader2 } from 'lucide-react';
import React from 'react';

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
}: {
  label: string;
  before: number;
  after: number;
  freed: number;
}) {
  return (
    <tr>
      <td style={{ padding: '4px 8px', color: '#d4d4d4' }}>{label}</td>
      <td style={{ padding: '4px 8px', color: '#808080', textAlign: 'right' }}>
        {formatBytes(before)}
      </td>
      <td style={{ padding: '4px 8px', color: '#808080', textAlign: 'right' }}>
        {formatBytes(after)}
      </td>
      <td
        style={{
          padding: '4px 8px',
          textAlign: 'right',
          color: freed > 0 ? '#4ec9b0' : freed < 0 ? '#f44747' : '#808080',
        }}
      >
        {freed > 0 ? '+' : ''}
        {formatBytes(freed)}
      </td>
    </tr>
  );
}

const btnStyle: React.CSSProperties = {
  padding: '6px 16px',
  background: '#3c3c3c',
  color: '#d4d4d4',
  border: 'none',
  borderRadius: 2,
  cursor: 'pointer',
  fontSize: 12,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

const GCTab: React.FC<GCTabProps> = ({
  gcResult,
  snapshotResult,
  gcLoading,
  snapshotLoading,
  error,
  onTriggerGC,
  onTakeSnapshot,
}) => {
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
          <h3 style={{ fontSize: 13, color: '#d4d4d4', margin: 0 }}>Garbage Collection</h3>
          <button
            onClick={onTriggerGC}
            disabled={gcLoading}
            style={{ ...btnStyle, background: gcLoading ? '#252526' : '#007acc' }}
          >
            {gcLoading && <Loader2 size={12} className="animate-spin" />}
            Trigger GC
          </button>
        </div>

        {gcResult && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #3c3c3c' }}>
                <th style={{ padding: '4px 8px', textAlign: 'left', color: '#808080' }}>Metric</th>
                <th style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>Before</th>
                <th style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>After</th>
                <th style={{ padding: '4px 8px', textAlign: 'right', color: '#808080' }}>Freed</th>
              </tr>
            </thead>
            <tbody>
              <CompareRow
                label="RSS"
                before={gcResult.before.rss}
                after={gcResult.after.rss}
                freed={gcResult.freed.rss}
              />
              <CompareRow
                label="Heap Used"
                before={gcResult.before.heapUsed}
                after={gcResult.after.heapUsed}
                freed={gcResult.freed.heapUsed}
              />
              <CompareRow
                label="Heap Total"
                before={gcResult.before.heapTotal}
                after={gcResult.after.heapTotal}
                freed={gcResult.freed.heapTotal}
              />
            </tbody>
          </table>
        )}
      </div>

      {/* Heap Snapshot Section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h3 style={{ fontSize: 13, color: '#d4d4d4', margin: 0 }}>Heap Snapshot</h3>
          <button
            onClick={onTakeSnapshot}
            disabled={snapshotLoading}
            style={{ ...btnStyle, background: snapshotLoading ? '#252526' : '#3c3c3c' }}
          >
            {snapshotLoading && <Loader2 size={12} className="animate-spin" />}
            Take Snapshot
          </button>
        </div>

        {snapshotResult && (
          <div
            style={{
              fontSize: 12,
              color: '#d4d4d4',
              background: '#252526',
              padding: 8,
              borderRadius: 2,
            }}
          >
            <div>
              <span style={{ color: '#808080' }}>File: </span>
              <span style={{ color: '#569cd6' }}>{snapshotResult.filename}</span>
            </div>
            <div>
              <span style={{ color: '#808080' }}>Size: </span>
              <span style={{ color: '#569cd6' }}>{formatBytes(snapshotResult.size)}</span>
            </div>
            <div>
              <span style={{ color: '#808080' }}>Path: </span>
              <span style={{ color: '#808080', fontSize: 10 }}>{snapshotResult.path}</span>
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
            background: '#2d2020',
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
