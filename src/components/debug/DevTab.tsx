import { ExternalLink, Loader2, Play, RefreshCw, Square } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';

type ServerMode = 'dev' | 'prod';

interface WorktreeServer {
  running: boolean;
  pid: number;
  port: number;
  startedAt: string;
  mode: string;
  clientPort: number | null;
}

interface WorktreeInfo {
  name: string;
  path: string;
  branch: string;
  isMain: boolean;
  server: WorktreeServer | null;
}

const DevTab: React.FC = () => {
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [loading, setLoading] = useState(true);
  // Track loading state as "name:mode" to distinguish dev vs prod actions
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const fetchWorktrees = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/debug/worktrees');
      if (res.ok) {
        const data = (await res.json()) as { worktrees: WorktreeInfo[]; currentPath: string };
        setWorktrees(data.worktrees);
        setCurrentPath(data.currentPath);
      }
    } catch {
      // Ignore fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWorktrees();
  }, [fetchWorktrees]);

  const handleStart = useCallback(
    async (name: string, mode: ServerMode) => {
      setActionLoading(`${name}:${mode}`);
      try {
        await fetch(`/api/debug/worktrees/${encodeURIComponent(name)}/start?mode=${mode}`, {
          method: 'POST',
        });
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await fetchWorktrees();
      } catch {
        // Ignore errors
      } finally {
        setActionLoading(null);
      }
    },
    [fetchWorktrees]
  );

  const handleStop = useCallback(
    async (name: string, mode: ServerMode) => {
      setActionLoading(`${name}:${mode}`);
      try {
        await fetch(`/api/debug/worktrees/${encodeURIComponent(name)}/stop?mode=${mode}`, {
          method: 'POST',
        });
        await new Promise((resolve) => setTimeout(resolve, 1000));
        await fetchWorktrees();
      } catch {
        // Ignore errors
      } finally {
        setActionLoading(null);
      }
    },
    [fetchWorktrees]
  );

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        rowBorder: '#1f2937',
        buttonBg: '#374151',
        runningBg: '#064e3b',
        runningText: '#6ee7b7',
        stoppedBg: '#1f2937',
        stoppedText: '#6b7280',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        rowBorder: '#ebebeb',
        buttonBg: '#e0e0e0',
        runningBg: '#d1fae5',
        runningText: '#065f46',
        stoppedBg: '#f3f4f6',
        stoppedText: '#6b7280',
      };

  const btnBase: React.CSSProperties = {
    padding: '3px 8px',
    color: colors.text,
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 10,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    background: colors.buttonBg,
    minWidth: 50,
  };

  if (loading) {
    return (
      <div
        style={{
          padding: 12,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          color: colors.textSecondary,
          height: '100%',
        }}
      >
        <Loader2 size={14} className="animate-spin" />
        {t('debug.dev.loading')}
      </div>
    );
  }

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
      {/* Header with refresh */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: colors.text }}>
          {t('debug.dev.title')}
        </span>
        <button
          onClick={() => void fetchWorktrees()}
          style={{ ...btnBase, fontSize: 11 }}
          title={t('debug.dev.refresh')}
        >
          <RefreshCw size={12} />
          {t('debug.dev.refresh')}
        </button>
      </div>

      {worktrees.length === 0 ? (
        <div
          style={{
            color: colors.textSecondary,
            fontSize: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <span>{t('debug.dev.empty')}</span>
          <code style={{ fontSize: 11, opacity: 0.7 }}>{t('debug.dev.emptyHint')}</code>
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
              <th style={{ padding: '4px 8px', textAlign: 'left', color: colors.textSecondary }}>
                {t('debug.dev.name')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'center', color: colors.textSecondary }}>
                {t('debug.dev.status')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'center', color: colors.textSecondary }}>
                {t('debug.dev.port')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                {t('debug.dev.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {worktrees.map((wt) => {
              const isRunning = wt.server?.running ?? false;
              const serverMode = wt.server?.mode;
              // Map backend mode values to our dev/prod labels
              const runningAsDev = serverMode === 'development' || serverMode === 'dev';
              const isCurrent = wt.path === currentPath;
              const displayPort = wt.server?.clientPort ?? wt.server?.port;

              const renderModeButton = (mode: ServerMode) => {
                const key = `${wt.name}:${mode}`;
                const isThisLoading = actionLoading === key;
                const isThisModeRunning =
                  isRunning && (mode === 'dev' ? runningAsDev : !runningAsDev);
                const label = mode === 'dev' ? 'Dev' : 'Prod';

                if (isThisLoading) {
                  return (
                    <span
                      key={mode}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        fontSize: 10,
                        color: colors.textSecondary,
                        minWidth: 50,
                        justifyContent: 'center',
                      }}
                    >
                      <Loader2 size={10} className="animate-spin" />
                    </span>
                  );
                }

                if (isThisModeRunning) {
                  return (
                    <button
                      key={mode}
                      onClick={() => void handleStop(wt.name, mode)}
                      style={{ ...btnBase, background: '#991b1b', color: '#fecaca' }}
                      disabled={actionLoading !== null}
                    >
                      <Square size={9} />
                      {label}
                    </button>
                  );
                }

                // If the other mode is running, disable this start button
                const otherModeRunning = isRunning && !isThisModeRunning;
                return (
                  <button
                    key={mode}
                    onClick={() => void handleStart(wt.name, mode)}
                    style={{
                      ...btnBase,
                      background: '#065f46',
                      color: '#a7f3d0',
                      ...(otherModeRunning ? { opacity: 0.4, cursor: 'not-allowed' } : {}),
                    }}
                    disabled={actionLoading !== null || otherModeRunning}
                  >
                    <Play size={9} />
                    {label}
                  </button>
                );
              };

              return (
                <tr key={wt.name} style={{ borderBottom: `1px solid ${colors.rowBorder}` }}>
                  <td style={{ padding: '6px 8px' }}>
                    <div
                      style={{
                        color: isCurrent ? '#22c55e' : colors.text,
                        fontWeight: isCurrent ? 600 : 500,
                      }}
                    >
                      {isCurrent ? '* ' : ''}
                      {wt.name}
                    </div>
                    <div
                      style={{
                        color: isCurrent ? '#4ade80' : colors.textSecondary,
                        fontSize: 10,
                      }}
                    >
                      {wt.branch}
                    </div>
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '2px 8px',
                        borderRadius: 9999,
                        fontSize: 10,
                        fontWeight: 600,
                        background: isRunning ? colors.runningBg : colors.stoppedBg,
                        color: isRunning ? colors.runningText : colors.stoppedText,
                      }}
                    >
                      {isRunning ? (runningAsDev ? 'Dev' : 'Prod') : t('debug.dev.stopped')}
                    </span>
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                    {isRunning && displayPort ? (
                      <a
                        href={`http://localhost:${displayPort}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          color: '#3b82f6',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                        title={t('debug.dev.openInBrowser')}
                      >
                        {displayPort}
                        <ExternalLink size={10} />
                      </a>
                    ) : (
                      <span style={{ color: colors.textSecondary }}>—</span>
                    )}
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                    {isCurrent ? (
                      <span style={{ fontSize: 10, color: colors.textSecondary }}>—</span>
                    ) : (
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        {renderModeButton('dev')}
                        {renderModeButton('prod')}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default DevTab;
