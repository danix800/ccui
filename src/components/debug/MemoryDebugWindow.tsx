import { Bug, Maximize2, Minimize2, X } from 'lucide-react';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import ContextTab from '@/components/debug/ContextTab';
import CostsTab from '@/components/debug/CostsTab';
import DevTab from '@/components/debug/DevTab';
import GCTab from '@/components/debug/GCTab';
import ListenersTab from '@/components/debug/ListenersTab';
import McpToolsTab from '@/components/debug/McpToolsTab';
import MemoryTab from '@/components/debug/MemoryTab';
import PerformanceTab from '@/components/debug/PerformanceTab';
import StressTestTab from '@/components/debug/StressTestTab';
import {
  useMemoryDebug,
  useGCActions,
  useEventListeners,
  useStressTest,
  formatBytes,
} from '@/hooks/useMemoryDebug';
import { bringToFront } from '@/utils/windowZIndex';

type TabId =
  | 'memory'
  | 'gc'
  | 'listeners'
  | 'stress'
  | 'dev'
  | 'costs'
  | 'perf'
  | 'context'
  | 'mcpTools';

interface MemoryDebugWindowProps {
  onClose: () => void;
}

const TAB_IDS: TabId[] = [
  'dev',
  'memory',
  'gc',
  'listeners',
  'stress',
  'costs',
  'perf',
  'context',
  'mcpTools',
];

const STORAGE_KEY = 'memory-debug-window-state';
const TAB_STORAGE_KEY = 'memory-debug-window-tab';
const MIN_W = 400;
const MIN_H = 300;

interface WindowState {
  x: number;
  y: number;
  w: number;
  h: number;
  minimized?: boolean;
  maximized?: boolean;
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
  const { t } = useTranslation('chat');
  const tabLabels: Record<TabId, string> = {
    memory: t('debug.tabs.memory'),
    gc: t('debug.tabs.gc'),
    listeners: t('debug.tabs.listeners'),
    stress: t('debug.tabs.stress'),
    dev: t('debug.tabs.dev'),
    costs: t('debug.tabs.costs'),
    perf: t('debug.tabs.performance'),
    context: t('debug.tabs.context'),
    mcpTools: t('debug.tabs.mcpTools'),
  };
  const [tab, setTabRaw] = useState<TabId>(() => {
    try {
      const saved = localStorage.getItem(TAB_STORAGE_KEY) as TabId | null;
      if (saved && TAB_IDS.includes(saved)) return saved;
    } catch {
      // ignore
    }
    return 'dev';
  });
  const setTab = useCallback((id: TabId) => {
    setTabRaw(id);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);
  const [initialState] = useState(loadState);
  const [minimized, setMinimized] = useState(() => !!initialState.minimized);
  const [maximized, setMaximized] = useState(() => !!initialState.maximized);
  const [beforeMaximize, setBeforeMaximize] = useState<WindowState | null>(null);
  const [pos, setPos] = useState<WindowState>(initialState);
  const [zIndex, setZIndex] = useState(() => bringToFront());

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const toggleMinimize = useCallback(() => {
    setMinimized((m) => !m);
  }, []);

  const toggleMaximize = useCallback(() => {
    setMaximized((prev) => {
      if (!prev) {
        setBeforeMaximize(pos);
        setMinimized(false);
      } else if (beforeMaximize) {
        setPos(beforeMaximize);
      }
      return !prev;
    });
  }, [pos, beforeMaximize]);

  // Hooks for data
  const { snapshot, samples, refreshInterval, setRefreshInterval, fetchMemory } =
    useMemoryDebug(true);
  const gc = useGCActions();
  const listeners = useEventListeners();
  const stress = useStressTest();

  // Save position/size/view state to localStorage on change
  useEffect(() => {
    saveState({ ...pos, minimized, maximized });
  }, [pos, minimized, maximized]);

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
        const ref = dragRef.current;
        if (!ref) return;
        const dx = ev.clientX - ref.startX;
        const dy = ev.clientY - ref.startY;
        setPos((p) => ({
          ...p,
          x: ref.startPosX + dx,
          y: ref.startPosY + dy,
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
        const ref = resizeRef.current;
        if (!ref) return;
        const dw = ev.clientX - ref.startX;
        const dh = ev.clientY - ref.startY;
        setPos((p) => ({
          ...p,
          w: Math.max(MIN_W, ref.startW + dw),
          h: Math.max(MIN_H, ref.startH + dh),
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

  // ── Styles ───────────────────────────────────────────────────────────────
  const containerStyle: React.CSSProperties = maximized
    ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : {
        position: 'fixed',
        left: pos.x,
        top: pos.y,
        width: pos.w,
        height: minimized ? 'auto' : pos.h,
        zIndex,
      };

  return (
    <div
      style={containerStyle}
      onMouseDown={handleFocus}
      className={`
        bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 shadow-2xl
        flex flex-col overflow-hidden font-mono text-xs
        ${maximized ? 'rounded-none border-0' : 'rounded-lg'}
      `}
    >
      {/* Title bar */}
      <div
        className={`
          bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!maximized ? 'cursor-grab' : ''}
        `}
        onMouseDown={maximized ? undefined : onDragStart}
        onDoubleClick={toggleMaximize}
      >
        <div className="flex items-center space-x-3">
          {/* macOS window buttons */}
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title={t('debug.window.close')}
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMinimize();
              }}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={minimized ? t('debug.window.expand') : t('debug.window.minimize')}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMaximize();
              }}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={maximized ? t('debug.window.restore') : t('debug.window.maximize')}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* Title */}
          <div className="flex items-center space-x-2">
            <Bug size={14} className="text-blue-500" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('debug.title')}
            </span>
          </div>

          {/* Minimized inline stats */}
          {minimized && snapshot && (
            <span className="text-[10px] text-gray-400 dark:text-gray-500">
              RSS {formatBytes(snapshot.processMemory.rss)} | Heap{' '}
              {formatBytes(snapshot.processMemory.heapUsed)}
            </span>
          )}
        </div>

        <div className="flex items-center">
          {/* Tabs (only when not minimized) */}
          {!minimized && (
            <div className="flex mr-2">
              {TAB_IDS.map((tabId) => (
                <button
                  key={tabId}
                  onClick={(e) => {
                    e.stopPropagation();
                    setTab(tabId);
                  }}
                  className={`px-2.5 py-1 text-[11px] border-b-2 transition-colors ${
                    tab === tabId
                      ? 'text-gray-700 dark:text-gray-200 border-blue-500'
                      : 'text-gray-400 dark:text-gray-500 border-transparent hover:text-gray-600 dark:hover:text-gray-300'
                  }`}
                >
                  {tabLabels[tabId]}
                </button>
              ))}
            </div>
          )}

          {/* Window controls */}
          <div className="flex items-center space-x-1 window-controls">
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMinimize();
              }}
              className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
              title={minimized ? t('debug.window.expand') : t('debug.window.minimize')}
            >
              <Minimize2 size={14} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleMaximize();
              }}
              className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
              title={maximized ? t('debug.window.restore') : t('debug.window.maximize')}
            >
              <Maximize2 size={14} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
              title={t('debug.window.close')}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {!minimized && (
        <div className="flex-1 min-h-0 overflow-hidden">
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
          {tab === 'dev' && <DevTab />}
          {tab === 'costs' && <CostsTab />}
          {tab === 'perf' && <PerformanceTab />}
          {tab === 'context' && <ContextTab />}
          {tab === 'mcpTools' && <McpToolsTab />}
        </div>
      )}

      {/* Resize handle */}
      {!minimized && !maximized && (
        <div
          onMouseDown={onResizeStart}
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize"
          style={{
            background: 'linear-gradient(135deg, transparent 50%, currentColor 50%)',
            opacity: 0.2,
          }}
        />
      )}
    </div>
  );
};

export default MemoryDebugWindow;
