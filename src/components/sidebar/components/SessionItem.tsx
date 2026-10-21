import { Asterisk, Clock, Trash2, Check, X, Copy, Pin, FileText, Link2, Tag } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo';
import CodexLogo from '@/components/CodexLogo';
import CursorLogo from '@/components/CursorLogo';
import DshLogo from '@/components/DshLogo';
import OpencodeLogo from '@/components/OpencodeLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { createLogger } from '@/utils/logger';
import { formatSessionRef } from '@/utils/sessionRef';
import { cn } from '@/utils/twUtils';

import type { SessionData } from '@/types/hooks';
import type { TFunction } from '@/utils/sidebarUtils';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

const log = createLogger('SessionItem');

interface SessionItemProps {
  currentTime: Date;
  editingSession?: string | null;
  editingSessionName?: string;
  formatTimeAgo: (timestamp: string, currentTime: Date, t: TFunction) => string;
  handleTouchClick: (handler: () => void) => (e: React.TouchEvent) => void;
  isPinned: boolean;
  onCancelEditingSession: () => void;
  onDeleteSession: (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider: string
  ) => void;
  onEditingSessionNameChange: (name: string) => void;
  onManageLinks?: (session: SessionListItem) => void;
  onProjectSelect: (project: ProjectViewModel) => void;
  onSessionClick: (session: SessionListItem, projectName: string) => void;
  onStartEditingSession: (session: SessionListItem) => void;
  onTogglePin: (sessionId: string) => void;
  onUpdateSessionTitle: (projectName: string, sessionId: string, newTitle: string) => void;
  project: ProjectViewModel;
  selectedSession?: SessionListItem | null;
  session: SessionListItem;
  sessionData: SessionData;
  t: TFunction;
}

interface ContextMenuPosition {
  x: number;
  y: number;
}

const SessionItem: React.FC<SessionItemProps> = ({
  session,
  project,
  sessionData,
  selectedSession,
  currentTime,
  isPinned,
  onSessionClick,
  onDeleteSession,
  onManageLinks,
  onTogglePin,
  handleTouchClick,
  formatTimeAgo,
  onProjectSelect,
  t,
  editingSession,
  editingSessionName,
  onEditingSessionNameChange,
  onUpdateSessionTitle,
  onStartEditingSession,
  onCancelEditingSession,
}) => {
  const { t: tSidebar } = useTranslation('sidebar');
  const {
    isCursorSession,
    isCodexSession,
    isOpencodeSession,
    isDshSession,
    sessionName,
    sessionTime,
    sessionStatus,
    hasActiveStatus,
    messageCount,
  } = sessionData;

  const sessionId = session.id;
  const selectedSessionId = selectedSession?.id;

  const [contextMenu, setContextMenu] = useState<ContextMenuPosition | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  // Close context menu on outside click, another context menu, or Escape
  useEffect(() => {
    if (!contextMenu) return;

    const handleClickOutside = () => closeContextMenu();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeContextMenu();
      }
    };

    document.addEventListener('click', handleClickOutside);
    document.addEventListener('contextmenu', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleClickOutside);
      document.removeEventListener('contextmenu', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu, closeContextMenu]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      // Don't show context menu for Cursor sessions
      if (isCursorSession) return;
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY });
    },
    [isCursorSession]
  );

  const handleRename = useCallback(() => {
    closeContextMenu();
    onStartEditingSession(session);
  }, [closeContextMenu, onStartEditingSession, session]);

  const handleDelete = useCallback(() => {
    closeContextMenu();
    onDeleteSession(project.path, sessionId, sessionName, session.provider);
  }, [closeContextMenu, onDeleteSession, project.path, sessionId, sessionName, session.provider]);

  const handleCopyAppId = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(session.id);
      closeContextMenu();
      setCopyToast(tSidebar('contextMenu.copied'));
      setTimeout(() => setCopyToast(null), 2000);
    } catch (_error) {
      log.error('failed to copy', { err: _error });
    }
  }, [session.id, closeContextMenu, tSidebar]);

  const handleCopySessionRef = useCallback(async () => {
    try {
      const ref = formatSessionRef({
        id: session.id,
        projectPath: session.projectPath,
        title: sessionName,
      });
      await navigator.clipboard.writeText(ref);
      closeContextMenu();
      setCopyToast(tSidebar('contextMenu.copied'));
      setTimeout(() => setCopyToast(null), 2000);
    } catch (_error) {
      log.error('failed to copy session ref', { err: _error });
    }
  }, [session.id, session.projectPath, sessionName, closeContextMenu, tSidebar]);

  const handleCopyRawId = useCallback(async () => {
    if (!session.provider_session_id) return;
    try {
      await navigator.clipboard.writeText(session.provider_session_id);
      closeContextMenu();
      setCopyToast(tSidebar('contextMenu.copied'));
      setTimeout(() => setCopyToast(null), 2000);
    } catch (_error) {
      log.error('failed to copy', { err: _error });
    }
  }, [session.provider_session_id, closeContextMenu, tSidebar]);

  const handleTogglePin = useCallback(() => {
    closeContextMenu();
    onTogglePin(sessionId);
  }, [closeContextMenu, onTogglePin, sessionId]);

  const handleManageLinks = useCallback(() => {
    closeContextMenu();
    onManageLinks?.(session);
  }, [closeContextMenu, onManageLinks, session]);

  const isClaudeSession = session.provider === 'claude';

  const handleCopyJsonlFilePath = useCallback(async () => {
    if (!session.provider_session_id) return;
    try {
      const encoded = session.projectPath.replace(/[/.]/g, '-');
      const filePath = `~/.claude/projects/${encoded}/${session.provider_session_id}.jsonl`;
      await navigator.clipboard.writeText(filePath);
      closeContextMenu();
      setCopyToast(tSidebar('contextMenu.copied'));
      setTimeout(() => setCopyToast(null), 2000);
    } catch (_error) {
      log.error('failed to copy', { err: _error });
    }
  }, [session.provider_session_id, session.projectPath, closeContextMenu, tSidebar]);

  const renderContextMenu = () => {
    if (!contextMenu) return null;

    const menuX = Math.min(contextMenu.x, window.innerWidth - 200);
    const menuHeight = isClaudeSession ? 380 : 290;
    const menuY = Math.min(contextMenu.y, window.innerHeight - menuHeight);

    return ReactDOM.createPortal(
      <div
        className="fixed bg-card border border-border rounded-lg shadow-xl py-1 z-50 min-w-[180px]"
        style={{ left: menuX, top: menuY }}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Set Tag */}
        {!isCodexSession && (
          <button
            className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
            onClick={handleRename}
          >
            <Tag className="w-4 h-4" />
            {tSidebar('contextMenu.sessionSetTag')}
          </button>
        )}

        {/* Pin / Unpin */}
        <button
          className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
          onClick={handleTogglePin}
        >
          <Pin className={cn('w-4 h-4', isPinned && 'fill-current')} />
          {isPinned ? tSidebar('contextMenu.sessionUnpin') : tSidebar('contextMenu.sessionPin')}
        </button>

        {/* Manage Links */}
        <button
          className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
          onClick={handleManageLinks}
        >
          <Link2 className="w-4 h-4" />
          {tSidebar('contextMenu.manageLinks')}
        </button>

        {/* Delete */}
        <button
          className="w-full px-3 py-2 text-sm text-left hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400 flex items-center gap-2"
          onClick={handleDelete}
        >
          <Trash2 className="w-4 h-4" />
          {tSidebar('contextMenu.sessionDelete')}
        </button>

        {/* Separator */}
        <div className="border-t border-border my-1" />

        {/* Copy session reference — first copy item, paste into any ChatInput */}
        <button
          className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
          onClick={handleCopySessionRef}
        >
          <Asterisk className="w-4 h-4" />
          {tSidebar('contextMenu.copySessionRef')}
        </button>

        {/* Copy App ID */}
        <button
          className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
          onClick={handleCopyAppId}
        >
          <Copy className="w-4 h-4" />
          {tSidebar('contextMenu.copyAppId')}
        </button>

        {/* Copy Raw ID */}
        <button
          className={cn(
            'w-full px-3 py-2 text-sm text-left flex items-center gap-2',
            session.provider_session_id
              ? 'hover:bg-accent'
              : 'text-muted-foreground/50 cursor-not-allowed'
          )}
          onClick={handleCopyRawId}
          disabled={!session.provider_session_id}
        >
          <Copy className="w-4 h-4" />
          {tSidebar('contextMenu.copyRawId')}
        </button>

        {/* JSONL file path — only for Claude Code sessions */}
        {isClaudeSession && (
          <>
            <div className="border-t border-border my-1" />
            <button
              className={cn(
                'w-full px-3 py-2 text-sm text-left flex items-center gap-2',
                session.provider_session_id
                  ? 'hover:bg-accent'
                  : 'text-muted-foreground/50 cursor-not-allowed'
              )}
              onClick={handleCopyJsonlFilePath}
              disabled={!session.provider_session_id}
            >
              <FileText className="w-4 h-4" />
              {tSidebar('contextMenu.copyJsonlFilePath')}
            </button>
          </>
        )}
      </div>,
      document.body
    );
  };

  return (
    <div data-testid="session-item" className="group relative pr-2">
      {/* Active session status indicator */}
      {hasActiveStatus && (
        <div className="absolute left-0 top-1/2 transform -translate-x-1 -translate-y-1/2">
          <div className="relative">
            <div
              className={cn(
                'h-2 rounded-full w-2',
                sessionStatus === 'completed'
                  ? 'bg-green-500'
                  : sessionStatus === 'failed'
                    ? 'bg-red-500'
                    : sessionStatus === 'waiting_input'
                      ? 'bg-amber-500'
                      : 'bg-blue-500'
              )}
            />
            {/*
              Previously rendered an `animate-ping` overlay for running / waiting_input
              sessions. That ran infinite per-session animations that kept the Chrome
              compositor active every frame; status is already differentiated by the
              colored dot above. See SessionStatusIndicator for the same fix.
            */}
          </div>
        </div>
      )}

      {/* Mobile Session Item */}
      <div className="md:hidden">
        <div
          className={cn(
            'p-2 mx-3 my-0.5 rounded-md bg-card border active:scale-[0.98] transition-all duration-150 relative',
            selectedSessionId === sessionId
              ? 'bg-primary/10 border-primary/40 border-l-2 border-l-primary'
              : sessionStatus === 'running'
                ? 'border-blue-500/30 bg-blue-50/5 dark:bg-blue-900/5'
                : sessionStatus === 'waiting_input'
                  ? 'border-amber-500/30 bg-amber-50/5 dark:bg-amber-900/5'
                  : sessionStatus === 'completed'
                    ? 'border-green-500/30 bg-green-50/5 dark:bg-green-900/5'
                    : sessionStatus === 'failed'
                      ? 'border-red-500/30 bg-red-50/5 dark:bg-red-900/5'
                      : 'border-border/30'
          )}
          onClick={() => {
            onProjectSelect(project);
            onSessionClick(session, project.name);
          }}
          onTouchEnd={handleTouchClick(() => {
            onProjectSelect(project);
            onSessionClick(session, project.name);
          })}
        >
          <div className="flex items-center gap-2">
            <div
              className={cn(
                'w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0',
                selectedSession?.id === session.id ? 'bg-primary/10' : 'bg-muted/50'
              )}
            >
              {isCursorSession ? (
                <CursorLogo className="w-3 h-3" />
              ) : isCodexSession ? (
                <CodexLogo className="w-3 h-3" />
              ) : isOpencodeSession ? (
                <OpencodeLogo className="w-3 h-3" />
              ) : isDshSession ? (
                <DshLogo className="w-3 h-3" />
              ) : (
                <ClaudeLogo className="w-3 h-3" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium truncate text-foreground">{sessionName}</div>
              <div className="flex items-center gap-1 mt-0.5">
                <Clock className="w-2.5 h-2.5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {formatTimeAgo(sessionTime, currentTime, t)}
                </span>
                {session.linkCount != null && session.linkCount > 0 && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-violet-400 text-violet-400"
                  >
                    <Link2 className="w-2.5 h-2.5 mr-0.5" />
                    {session.linkCount}
                  </Badge>
                )}
                {session.hasPgeData && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-blue-400 text-blue-400 dark:border-blue-500 dark:text-blue-500"
                  >
                    T
                  </Badge>
                )}
                {session.title && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-green-400 text-green-600 dark:border-green-500 dark:text-green-400 max-w-[80px] truncate"
                    title={session.title}
                  >
                    {session.title}
                  </Badge>
                )}
                {messageCount > 0 && (
                  <Badge variant="secondary" className="text-xs px-1 py-0 ml-auto">
                    {messageCount}
                  </Badge>
                )}
                {session.costUsd != null && session.costUsd > 0 && (
                  <Badge
                    variant="outline"
                    className="text-xs px-1 py-0 text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700"
                  >
                    $
                    {session.costUsd < 0.01
                      ? session.costUsd.toFixed(4)
                      : session.costUsd.toFixed(2)}
                  </Badge>
                )}
              </div>
            </div>
            {!isCursorSession && (
              <button
                className="w-5 h-5 rounded-md bg-red-50 dark:bg-red-900/20 flex items-center justify-center active:scale-95 transition-transform opacity-70 ml-1"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSession(project.path, sessionId, sessionName, session.provider);
                }}
                onTouchEnd={handleTouchClick(() =>
                  onDeleteSession(project.path, sessionId, sessionName, session.provider)
                )}
              >
                <Trash2 className="w-2.5 h-2.5 text-red-600 dark:text-red-400" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Session Item */}
      <div className="hidden md:flex items-center">
        <Button
          variant="ghost"
          className={cn(
            'flex-1 min-w-0 justify-start p-2 h-auto font-normal text-left hover:bg-accent/50 transition-colors duration-200',
            selectedSessionId === sessionId &&
              'bg-primary/15 text-primary border-l-2 border-primary font-medium'
          )}
          onClick={() => onSessionClick(session, project.name)}
          onTouchEnd={handleTouchClick(() => onSessionClick(session, project.name))}
          onContextMenu={handleContextMenu}
        >
          <div className="flex items-start gap-2 min-w-0 w-full">
            {isCursorSession ? (
              <CursorLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : isCodexSession ? (
              <CodexLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : isOpencodeSession ? (
              <OpencodeLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : isDshSession ? (
              <DshLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : (
              <ClaudeLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium truncate text-foreground">{sessionName}</div>
              <div className="flex items-center gap-1 mt-0.5">
                <Clock className="w-2.5 h-2.5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {formatTimeAgo(sessionTime, currentTime, t)}
                </span>
                {session.linkCount != null && session.linkCount > 0 && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-violet-400 text-violet-400"
                  >
                    <Link2 className="w-2.5 h-2.5 mr-0.5" />
                    {session.linkCount}
                  </Badge>
                )}
                {session.hasPgeData && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-blue-400 text-blue-400 dark:border-blue-500 dark:text-blue-500"
                  >
                    T
                  </Badge>
                )}
                {session.title && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-green-400 text-green-600 dark:border-green-500 dark:text-green-400 max-w-[80px] truncate"
                    title={session.title}
                  >
                    {session.title}
                  </Badge>
                )}
                {messageCount > 0 && (
                  <Badge variant="secondary" className="text-xs px-1 py-0 ml-auto">
                    {messageCount}
                  </Badge>
                )}
                {session.costUsd != null && session.costUsd > 0 && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'text-xs px-1 py-0 text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700',
                      messageCount <= 0 && 'ml-auto'
                    )}
                  >
                    $
                    {session.costUsd < 0.01
                      ? session.costUsd.toFixed(4)
                      : session.costUsd.toFixed(2)}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </Button>

        {/* Pin icon — sibling of Button, never nested inside it */}
        <button
          className={cn(
            'flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-md transition-all duration-150',
            isPinned
              ? 'text-primary opacity-80 hover:opacity-100'
              : 'text-muted-foreground/40 opacity-0 group-hover:opacity-100 hover:text-muted-foreground'
          )}
          onClick={() => onTogglePin(sessionId)}
          title={
            isPinned ? tSidebar('contextMenu.sessionUnpin') : tSidebar('contextMenu.sessionPin')
          }
        >
          <Pin className={cn('w-3 h-3', isPinned && 'fill-current')} />
        </button>
        {/* Inline edit mode (triggered by context menu Rename) */}
        {!isCursorSession && editingSession === sessionId && !isCodexSession && (
          <div className="absolute right-2 top-1/2 transform -translate-y-1/2 flex items-center gap-1">
            <input
              type="text"
              value={editingSessionName || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                onEditingSessionNameChange(e.target.value)
              }
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  onUpdateSessionTitle(project.path, sessionId, editingSessionName || '');
                } else if (e.key === 'Escape') {
                  onCancelEditingSession();
                }
              }}
              onClick={(e) => e.stopPropagation()}
              className="w-32 px-2 py-1 text-xs border border-border rounded bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              autoFocus
            />
            <button
              className="w-6 h-6 bg-green-50 hover:bg-green-100 dark:bg-green-900/20 dark:hover:bg-green-900/40 rounded flex items-center justify-center"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateSessionTitle(project.path, sessionId, editingSessionName || '');
              }}
              title={t('tooltips.save')}
            >
              <Check className="w-3 h-3 text-green-600 dark:text-green-400" />
            </button>
            <button
              className="w-6 h-6 bg-gray-50 hover:bg-gray-100 dark:bg-gray-900/20 dark:hover:bg-gray-900/40 rounded flex items-center justify-center"
              onClick={(e) => {
                e.stopPropagation();
                onCancelEditingSession();
              }}
              title={t('tooltips.cancel')}
            >
              <X className="w-3 h-3 text-gray-600 dark:text-gray-400" />
            </button>
          </div>
        )}
      </div>

      {/* Context Menu Portal */}
      {renderContextMenu()}

      {/* Copy Toast Portal */}
      {copyToast &&
        ReactDOM.createPortal(
          <div className="fixed bottom-4 left-1/2 transform -translate-x-1/2 bg-foreground text-background px-4 py-2 rounded-lg shadow-lg text-sm z-50 animate-in fade-in slide-in-from-bottom-2">
            {copyToast}
          </div>,
          document.body
        )}
    </div>
  );
};

export default SessionItem;
