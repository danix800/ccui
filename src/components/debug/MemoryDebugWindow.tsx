import { Minus, X, Bug } from 'lucide-react';
import React, { useState, useRef, useCallback, useEffect } from 'react';

import CostsTab from '@/components/debug/CostsTab';
import GCTab from '@/components/debug/GCTab';
import ListenersTab from '@/components/debug/ListenersTab';
import MemoryTab from '@/components/debug/MemoryTab';
import StressTestTab from '@/components/debug/StressTestTab';
import { useTheme } from '@/contexts/useTheme';
import {
  useMemoryDebug,
  useGCActions,
  useEventListeners,
  useStressTest,
  formatBytes,
} from '@/hooks/useMemoryDebug';
import { bringToFront } from '@/utils/windowZIndex';

type TabId = 'memory' | 'gc' | 'listeners' | 'stress' | 'costs';

interface MemoryDebugWindowProps {
  onClose: () => void;
}

const TABS: { id: TabId; label: string }[] = [
  { id: 'memory', label: 'Memory' },
  { id: 'gc', label: 'GC' },
  { id: 'listeners', label: 'Listeners' },
  { id: 'stress', label: 'Stress' },
  { id: 'costs', label: 'Costs' },
];

const STORAGE_KEY = 'memory-debug-window-state';
const MIN_W = 400;
const MIN_H = 300;
const MAX_W = 900;
const MAX_H = 700;

interface WindowState {
  x: number;
  y: number;
  w: number;
  h: number;
}

function loadState(): WindowState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as WindowState;
  } catch {
    // ignore
  }
  return {
    x: Math.max(window.innerWidth - 620, 20),
    y: Math.max(window.innerHeight - 460, 20),
    w: 600,
    h: 440,
  };
}

function saveState(state: WindowState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

const MemoryDebugWindow: React.FC<MemoryDebugWindowProps> = ({ onClose }) => {
  const [tab, setTab] = useState<TabId>('memory');
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState<WindowState>(loadState);
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const { isDarkMode } = useTheme();

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  // Hooks for data
  const { snapshot, samples, refreshInterval, setRefreshInterval, fetchMemory } =
    useMemoryDebug(true);
  const gc = useGCActions();
  const listeners = useEventListeners();
  const stress = useStressTest();

  // Save position/size to localStorage on change
  useEffect(() => {
    saveState(pos);
  }, [pos]);

  // ── Drag logic ───────────────────────────────────────────────────────────
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  const onDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startPosX: pos.x,
        startPosY: pos.y,
      };

      const onMove = (ev: MouseEvent) => {
        if (!dragRef.current) return;
        const dx = ev.clientX - dragRef.current.startX;
        const dy = ev.clientY - dragRef.current.startY;
        setPos((p) => ({
          ...p,
          x: dragRef.current!.startPosX + dx,
          y: dragRef.current!.startPosY + dy,
        }));
      };
      const onUp = () => {
        dragRef.current = null;
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [pos.x, pos.y]
  );

  // ── Resize logic ─────────────────────────────────────────────────────────
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  } | null>(null);

  const onResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      resizeRef.current = { startX: e.clientX, startY: e.clientY, startW: pos.w, startH: pos.h };

      const onMove = (ev: MouseEvent) => {
        if (!resizeRef.current) return;
        const dw = ev.clientX - resizeRef.current.startX;
        const dh = ev.clientY - resizeRef.current.startY;
        setPos((p) => ({
          ...p,
          w: Math.min(MAX_W, Math.max(MIN_W, resizeRef.current!.startW + dw)),
          h: Math.min(MAX_H, Math.max(MIN_H, resizeRef.current!.startH + dh)),
        }));
      };
      const onUp = () => {
        resizeRef.current = null;
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [pos.w, pos.h]
  );

  // ── Theme colors ─────────────────────────────────────────────────────────
  const colors = isDarkMode
    ? {
        bg: '#111827',
        titleBarBg: '#1f2937',
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        resizeHandle: 'linear-gradient(135deg, transparent 50%, #374151 50%)',
      }
    : {
        bg: '#ffffff',
        titleBarBg: '#f0f0f0',
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        resizeHandle: 'linear-gradient(135deg, transparent 50%, #d0d0d0 50%)',
      };

  // ── Styles ───────────────────────────────────────────────────────────────
  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    left: pos.x,
    top: pos.y,
    width: pos.w,
    height: minimized ? 32 : pos.h,
    background: colors.bg,
    border: `1px solid ${colors.border}`,
    borderRadius: 4,
    display: 'flex',
    flexDirection: 'column',
    fontFamily: 'Menlo, Monaco, Consolas, monospace',
    fontSize: 12,
    color: colors.text,
    zIndex: zIndex,
    boxShadow: isDarkMode ? '0 8px 32px rgba(0,0,0,0.5)' : '0 8px 32px rgba(0,0,0,0.15)',
    overflow: 'hidden',
    transition: minimized ? 'height 0.15s ease' : undefined,
  };

  const titleBarStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    height: 32,
    background: colors.titleBarBg,
    borderBottom: minimized ? 'none' : `1px solid ${colors.border}`,
    cursor: 'move',
    userSelect: 'none',
    flexShrink: 0,
    padding: '0 8px',
    gap: 4,
  };

  return (
    <div style={containerStyle} onMouseDown={handleFocus}>
      {/* Title bar */}
      <div style={titleBarStyle} onMouseDown={onDragStart}>
        <Bug size={14} style={{ color: '#007acc', flexShrink: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 600, marginRight: 8, color: colors.text }}>
          Debug
        </span>

        {/* Minimized inline stats */}
        {minimized && snapshot && (
          <span style={{ fontSize: 10, color: colors.textSecondary, marginRight: 'auto' }}>
            RSS {formatBytes(snapshot.processMemory.rss)} | Heap{' '}
            {formatBytes(snapshot.processMemory.heapUsed)}
          </span>
        )}

        {/* Tabs (only when not minimized) */}
        {!minimized && (
          <div style={{ display: 'flex', gap: 0, marginRight: 'auto' }}>
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setTab(t.id);
                }}
                style={{
                  padding: '4px 10px',
                  background: 'transparent',
                  color: tab === t.id ? colors.text : colors.textSecondary,
                  border: 'none',
                  borderBottom: tab === t.id ? '2px solid #007acc' : '2px solid transparent',
                  cursor: 'pointer',
                  fontSize: 11,
                  fontFamily: 'inherit',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* Window controls */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMinimized((m) => !m);
          }}
          style={{
            background: 'none',
            border: 'none',
            color: colors.textSecondary,
            cursor: 'pointer',
            padding: 2,
          }}
          title={minimized ? 'Expand' : 'Minimize'}
        >
          <Minus size={14} />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          style={{
            background: 'none',
            border: 'none',
            color: colors.textSecondary,
            cursor: 'pointer',
            padding: 2,
          }}
          title="Close"
        >
          <X size={14} />
        </button>
      </div>

      {/* Content */}
      {!minimized && (
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {tab === 'memory' && (
            <MemoryTab
              snapshot={snapshot}
              samples={samples}
              refreshInterval={refreshInterval}
              setRefreshInterval={setRefreshInterval}
              onRefresh={fetchMemory}
            />
          )}
          {tab === 'gc' && (
            <GCTab
              gcResult={gc.gcResult}
              snapshotResult={gc.snapshotResult}
              gcLoading={gc.gcLoading}
              snapshotLoading={gc.snapshotLoading}
              error={gc.error}
              onTriggerGC={gc.triggerGC}
              onTakeSnapshot={gc.takeHeapSnapshot}
            />
          )}
          {tab === 'listeners' && (
            <ListenersTab
              stats={listeners.stats}
              loading={listeners.loading}
              onRefresh={listeners.refresh}
            />
          )}
          {tab === 'stress' && (
            <StressTestTab
              results={stress.results}
              running={stress.running}
              onRunScenario={stress.runScenario}
              onRunAll={stress.runAll}
              onClear={stress.clearResults}
            />
          )}
          {tab === 'costs' && <CostsTab />}
        </div>
      )}

      {/* Resize handle */}
      {!minimized && (
        <div
          onMouseDown={onResizeStart}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: 16,
            height: 16,
            cursor: 'nwse-resize',
            background: colors.resizeHandle,
            borderRadius: '0 0 4px 0',
          }}
        />
      )}
    </div>
  );
};

export default MemoryDebugWindow;
