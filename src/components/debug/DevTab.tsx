import { ExternalLink, FileText, Loader2, Play, RefreshCw, Square } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';

interface WorktreeServer {
  running: boolean;
  pid: number;
  port: number;
  startedAt: string;
  mode: string;
  clientPort: number | null;
  commitSha: string | null;
}

interface WorktreeGitInfo {
  headCommit: string;
  dirty: boolean;
  startedCommit: string | null;
  drifted: boolean;
}

interface WorktreeInfo {
  name: string;
  path: string;
  branch: string;
  isMain: boolean;
  hasLog: boolean;
  server: WorktreeServer | null;
  git: WorktreeGitInfo | null;
}

const DevTab: React.FC = () => {
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [expandedLog, setExpandedLog] = useState<string | null>(null);
  const [logContent, setLogContent] = useState<string>('');
  const [logLoading, setLogLoading] = useState(false);
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const logRef = useRef<HTMLPreElement>(null);

  const fetchLog = useCallback(async (name: string) => {
    try {
      const res = await fetch(`/api/debug/worktrees/${encodeURIComponent(name)}/log?lines=80`);
      if (res.ok) {
        const data = (await res.json()) as { content: string; exists: boolean };
        setLogContent(data.exists ? data.content : '(no server.log)');
      }
    } catch {
      // Ignore polling errors
    }
  }, []);

  // Auto-poll log content every 3s while expanded
  useEffect(() => {
    if (!expandedLog) return;
    const id = setInterval(() => void fetchLog(expandedLog), 3000);
    return () => clearInterval(id);
  }, [expandedLog, fetchLog]);

  // Auto-scroll log to bottom on content change
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logContent]);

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
    async (name: string) => {
      setActionLoading(name);
      try {
        await fetch(`/api/debug/worktrees/${encodeURIComponent(name)}/start`, { method: 'POST' });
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
    async (name: string) => {
      setActionLoading(name);
      try {
        await fetch(`/api/debug/worktrees/${encodeURIComponent(name)}/stop`, { method: 'POST' });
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

  const toggleLog = useCallback(
    async (name: string) => {
      if (expandedLog === name) {
        setExpandedLog(null);
        return;
      }
      setLogLoading(true);
      setExpandedLog(name);
      await fetchLog(name);
      setLogLoading(false);
    },
    [expandedLog, fetchLog]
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
        logBg: '#0d1117',
        logBorder: '#21262d',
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
        logBg: '#f6f8fa',
        logBorder: '#d0d7de',
      };

  const btnBase: React.CSSProperties = {
    padding: '4px 10px',
    color: colors.text,
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 11,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    background: colors.buttonBg,
    minWidth: 60,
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

  const hoverBg = isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)';

  const colCount = 6;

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
          style={btnBase}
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
                {t('debug.dev.version')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'center', color: colors.textSecondary }}>
                {t('debug.dev.status')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'center', color: colors.textSecondary }}>
                {t('debug.dev.port')}
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'center', color: colors.textSecondary }}>
                Log
              </th>
              <th style={{ padding: '4px 8px', textAlign: 'right', color: colors.textSecondary }}>
                {t('debug.dev.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {worktrees.map((wt) => {
              const isRunning = wt.server?.running ?? false;
              const isLoading = actionLoading === wt.name;
              const isCurrent = wt.path === currentPath;
              const displayPort = wt.server?.clientPort ?? wt.server?.port;
              const displayName = wt.isMain ? `${wt.name} (main)` : wt.name;
              const isLogExpanded = expandedLog === wt.name;
              const isHovered = hoveredRow === wt.name;

              return (
                <React.Fragment key={wt.name}>
                  <tr
                    style={{
                      borderBottom: `1px solid ${colors.rowBorder}`,
                      background: isHovered ? hoverBg : 'transparent',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={() => setHoveredRow(wt.name)}
                    onMouseLeave={() => setHoveredRow(null)}
                  >
                    <td style={{ padding: '6px 8px' }}>
                      <div
                        style={{
                          color: isCurrent ? '#22c55e' : colors.text,
                          fontWeight: isCurrent ? 600 : 500,
                        }}
                      >
                        {isCurrent ? '* ' : ''}
                        {displayName}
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
                      {(() => {
                        if (!isRunning || !wt.git) {
                          return <span style={{ color: colors.textSecondary }}>—</span>;
                        }
                        const { headCommit, dirty, startedCommit, drifted } = wt.git;
                        const dirtySuffix = dirty ? '*' : '';
                        if (drifted && startedCommit) {
                          return (
                            <span
                              style={{
                                fontFamily: 'ui-monospace, monospace',
                                fontSize: 10,
                                color: '#ef4444',
                              }}
                              title={`Started: ${startedCommit}, Current: ${headCommit}${dirty ? ' (dirty)' : ''}`}
                            >
                              {startedCommit}:{headCommit}
                              {dirtySuffix}
                            </span>
                          );
                        }
                        if (dirty) {
                          return (
                            <span
                              style={{
                                fontFamily: 'ui-monospace, monospace',
                                fontSize: 10,
                                color: '#ef4444',
                              }}
                              title={`${headCommit} (dirty)`}
                            >
                              {headCommit}
                              {dirtySuffix}
                            </span>
                          );
                        }
                        return (
                          <span
                            style={{
                              fontFamily: 'ui-monospace, monospace',
                              fontSize: 10,
                              color: '#22c55e',
                            }}
                            title={headCommit}
                          >
                            {headCommit}
                          </span>
                        );
                      })()}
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
                        {isRunning ? t('debug.dev.running') : t('debug.dev.stopped')}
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
                    <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                      {wt.hasLog ? (
                        <button
                          onClick={() => void toggleLog(wt.name)}
                          style={{
                            ...btnBase,
                            minWidth: 'auto',
                            padding: '3px 6px',
                            background: isLogExpanded ? '#1d4ed8' : colors.buttonBg,
                            color: isLogExpanded ? '#fff' : colors.textSecondary,
                          }}
                          title="server.log"
                        >
                          <FileText size={11} />
                        </button>
                      ) : (
                        <span style={{ color: colors.textSecondary }}>—</span>
                      )}
                    </td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                      {isCurrent ? (
                        <span style={{ fontSize: 10, color: colors.textSecondary }}>—</span>
                      ) : isLoading ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            color: colors.textSecondary,
                          }}
                        >
                          <Loader2 size={12} className="animate-spin" />
                          {isRunning ? t('debug.dev.stopping') : t('debug.dev.starting')}
                        </span>
                      ) : isRunning ? (
                        <button
                          onClick={() => void handleStop(wt.name)}
                          style={{ ...btnBase, background: '#991b1b', color: '#fecaca' }}
                          disabled={actionLoading !== null}
                        >
                          <Square size={10} />
                          {t('debug.dev.stop')}
                        </button>
                      ) : (
                        <button
                          onClick={() => void handleStart(wt.name)}
                          style={{ ...btnBase, background: '#065f46', color: '#a7f3d0' }}
                          disabled={actionLoading !== null}
                        >
                          <Play size={10} />
                          {t('debug.dev.start')}
                        </button>
                      )}
                    </td>
                  </tr>
                  {isLogExpanded && (
                    <tr>
                      <td colSpan={colCount} style={{ padding: 0 }}>
                        <pre
                          ref={logRef}
                          style={{
                            margin: 0,
                            padding: 8,
                            fontSize: 10,
                            lineHeight: 1.4,
                            fontFamily: 'ui-monospace, monospace',
                            background: colors.logBg,
                            border: `1px solid ${colors.logBorder}`,
                            borderRadius: 2,
                            maxHeight: 200,
                            overflow: 'auto',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-all',
                            color: colors.text,
                          }}
                        >
                          {logLoading ? (
                            <span style={{ color: colors.textSecondary }}>Loading...</span>
                          ) : (
                            logContent || '(empty)'
                          )}
                        </pre>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default DevTab;
