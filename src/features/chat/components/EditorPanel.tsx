/**
 * EditorPanel
 *
 * Embeds a single code-server instance in an iframe alongside the chat.
 * Switches workspaces via the ?folder= URL parameter.
 *
 * Two expansion modes:
 * - Panel maximize (controlled by parent): fills the chat area, hides outline
 * - Viewport fullscreen (internal state): fixed overlay covering entire viewport
 */

import { Cable, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTheme } from '@/contexts/useTheme';
import { authenticatedFetch } from '@/utils/api';

interface EditorPanelProps {
  visible: boolean;
  workspacePath: string | null;
  onClose: () => void;
  width: number;
  isResizing?: boolean;
  isMaximized?: boolean;
  onMaximizeToggle?: () => void;
}

type EditorStatus = 'idle' | 'starting' | 'ready' | 'error';

export default function EditorPanel({
  visible,
  workspacePath,
  onClose,
  width,
  isResizing,
  isMaximized,
  onMaximizeToggle,
}: EditorPanelProps) {
  const [status, setStatus] = useState<EditorStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState(
    () => localStorage.getItem('isEditorFullscreen') === 'true'
  );
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const { isDarkMode } = useTheme();
  const [editorPort, setEditorPort] = useState<number | null>(null);
  const [connectionMode, setConnectionMode] = useState(
    () => localStorage.getItem('editorConnectionMode') || 'proxy'
  );
  const [iframeKey, setIframeKey] = useState(0);

  const ensureEditor = useCallback(async () => {
    setStatus('starting');
    setErrorMessage('');

    try {
      // Set the theme before ensuring the editor is ready,
      // so code-server picks up the correct theme on first launch
      await authenticatedFetch('/api/editor/theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDark: isDarkMode }),
      });

      const res = await authenticatedFetch('/api/editor/ensure', {
        method: 'POST',
      });

      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error || 'Failed to start editor');
      }

      const data = (await res.json()) as { port: number };
      setEditorPort(data.port);
      setStatus('ready');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErrorMessage(message);
      setStatus('error');
    }
  }, [isDarkMode]);

  // Ensure code-server is running when panel becomes visible
  useEffect(() => {
    if (visible && workspacePath && status === 'idle') {
      void ensureEditor();
    }
  }, [visible, workspacePath, status, ensureEditor]);

  // Escape key exits fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isFullscreen]);

  useEffect(() => {
    localStorage.setItem('isEditorFullscreen', String(isFullscreen));
  }, [isFullscreen]);

  // Listen for connection mode changes from Settings or other tabs
  useEffect(() => {
    const handleModeChange = (e: Event) => {
      const mode = (e as CustomEvent).detail as string;
      setConnectionMode(mode);
      setIframeKey((k) => k + 1);
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'editorConnectionMode' && e.newValue) {
        setConnectionMode(e.newValue);
        setIframeKey((k) => k + 1);
      }
    };
    window.addEventListener('editorConnectionModeChanged', handleModeChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('editorConnectionModeChanged', handleModeChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Sync code-server theme with CCUI dark/light mode
  const themeSyncedRef = useRef(false);
  useEffect(() => {
    if (status !== 'ready') return;
    void authenticatedFetch('/api/editor/theme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isDark: isDarkMode }),
    }).then(() => {
      if (themeSyncedRef.current) {
        setIframeKey((k) => k + 1); // Works for both proxy and direct mode
      }
      themeSyncedRef.current = true;
    });
  }, [isDarkMode, status]);

  if (!visible) return null;

  // Build the iframe URL with ?folder= for workspace switching
  const editorUrl =
    status === 'ready' && workspacePath
      ? connectionMode === 'direct' && editorPort
        ? `http://127.0.0.1:${editorPort}/?folder=${encodeURIComponent(workspacePath)}`
        : `/api/editor/proxy/?folder=${encodeURIComponent(workspacePath)}`
      : null;

  // Determine container styling
  const containerStyle: React.CSSProperties = isFullscreen
    ? {} // fullscreen uses className for fixed positioning
    : isMaximized
      ? { flex: 1 }
      : { width };

  const containerClassName = isFullscreen
    ? 'fixed inset-0 z-50 flex flex-col bg-gray-900'
    : 'h-full flex flex-col bg-gray-900';

  return (
    <div className={containerClassName} style={containerStyle}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-gray-800 border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <svg
            className="w-4 h-4 text-blue-400 flex-shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth="2"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
            />
          </svg>
          <span className="text-xs text-gray-300 truncate">{workspacePath || 'No workspace'}</span>
        </div>
        <div className="flex items-center gap-1">
          {/* Connection mode toggle */}
          {status === 'ready' && (
            <button
              onClick={() => {
                const newMode = connectionMode === 'proxy' ? 'direct' : 'proxy';
                setConnectionMode(newMode);
                localStorage.setItem('editorConnectionMode', newMode);
                window.dispatchEvent(
                  new CustomEvent('editorConnectionModeChanged', { detail: newMode })
                );
                setIframeKey((k) => k + 1);
              }}
              className="p-1 rounded hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
              title={
                connectionMode === 'direct'
                  ? 'Direct mode (click for proxy)'
                  : 'Proxy mode (click for direct)'
              }
            >
              {connectionMode === 'direct' ? (
                <Zap className="w-4 h-4 text-yellow-400" />
              ) : (
                <Cable className="w-4 h-4" />
              )}
            </button>
          )}
          {/* Open in new tab */}
          {editorUrl && (
            <button
              onClick={() => window.open(editorUrl, '_blank')}
              className="p-1 rounded hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
              title="Open in new tab"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                />
              </svg>
            </button>
          )}
          {/* Panel maximize (fill chat area) - only when not in viewport fullscreen */}
          {onMaximizeToggle && !isFullscreen && (
            <button
              onClick={onMaximizeToggle}
              className="p-1 rounded hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              {isMaximized ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 9L4 4m0 0v4m0-4h4m6 6l5 5m0 0v-4m0 4h-4"
                  />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15 3h6m0 0v6m0-6l-7 7M9 21H3m0 0v-6m0 6l7-7"
                  />
                </svg>
              )}
            </button>
          )}
          {/* Viewport fullscreen */}
          <button
            onClick={() => setIsFullscreen((v) => !v)}
            className="p-1 rounded hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
          >
            {isFullscreen ? (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 9V4h5M18 9V4h-5M6 15v5h5M18 15v5h-5"
                />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 7V3h4M21 7V3h-4M3 17v4h4M21 17v4h-4"
                />
              </svg>
            )}
          </button>
          <button
            onClick={() => {
              setIsFullscreen(false);
              onClose();
            }}
            className="p-1 rounded hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
            title="Close editor"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 relative">
        {status === 'starting' && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
            <div className="flex flex-col items-center gap-3">
              <div className="animate-spin rounded-full h-8 w-8 border-2 border-gray-600 border-t-blue-400" />
              <span className="text-sm text-gray-400">Starting editor...</span>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-900 p-4">
            <div className="flex flex-col items-center gap-3 max-w-sm text-center">
              <svg
                className="w-10 h-10 text-red-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
                />
              </svg>
              <p className="text-sm text-red-300">{errorMessage}</p>
              <button
                onClick={() => void ensureEditor()}
                className="px-3 py-1.5 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded transition-colors"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {editorUrl && (
          <iframe
            key={iframeKey}
            ref={iframeRef}
            src={editorUrl}
            className={`w-full h-full border-0${isResizing && !isFullscreen ? ' pointer-events-none' : ''}`}
            title="VS Code Editor"
            allow="clipboard-read; clipboard-write"
          />
        )}
      </div>
    </div>
  );
}
