import { Clock, Trash2, Edit2, Check, X } from 'lucide-react';
import React from 'react';

import { cn } from '../../../utils/twUtils';
import ClaudeLogo from '../../ClaudeLogo';
import CodexLogo from '../../CodexLogo';
import CursorLogo from '../../CursorLogo';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';

import type { Project, Session, TranslationFunction } from '../../../types/components';
import type { SessionData } from '../../../types/hooks';
import type { TFunction } from '../../../utils/sidebarUtils';

interface SessionItemProps {
  currentTime: Date;
  editingSession?: string | null;
  editingSessionName?: string;
  formatTimeAgo: (timestamp: string, currentTime: Date, t: TranslationFunction) => string;
  handleTouchClick: (handler: () => void) => (e: React.TouchEvent) => void;
  onCancelEditingSession: () => void;
  onDeleteSession: (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider: string
  ) => void;
  onEditingSessionNameChange: (name: string) => void;
  onProjectSelect: (project: Project) => void;
  onSessionClick: (session: Session, projectName: string) => void;
  onStartEditingSession: (session: Session) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, newSummary: string) => void;
  project: Project;
  selectedSession?: Session | null;
  session: Session;
  sessionData: SessionData;
  t: TFunction;
}

const SessionItem: React.FC<SessionItemProps> = ({
  session,
  project,
  sessionData,
  selectedSession,
  currentTime,
  onSessionClick,
  onDeleteSession,
  handleTouchClick,
  formatTimeAgo,
  onProjectSelect,
  t,
  editingSession,
  editingSessionName,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
}) => {
  const {
    isCursorSession,
    isCodexSession,
    sessionName,
    sessionTime,
    sessionStatus,
    hasActiveStatus,
    messageCount,
  } = sessionData;

  // Use session_id as primary identifier (required), fallback to id for display purposes
  const sessionId = session.session_id ?? session.id ?? '';
  const selectedSessionId = selectedSession?.session_id ?? selectedSession?.id;

  return (
    <div data-testid="session-item" className="group relative">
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
            {sessionStatus === 'running' && (
              <div className="bg-blue-400 h-2 inset-0 opacity-75 rounded-full absolute animate-ping" />
            )}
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
                {messageCount > 0 && (
                  <Badge variant="secondary" className="text-xs px-1 py-0 ml-auto">
                    {messageCount}
                  </Badge>
                )}
                <span className="ml-1 opacity-70">
                  {isCursorSession ? (
                    <CursorLogo className="w-3 h-3" />
                  ) : isCodexSession ? (
                    <CodexLogo className="w-3 h-3" />
                  ) : (
                    <ClaudeLogo className="w-3 h-3" />
                  )}
                </span>
              </div>
            </div>
            {!isCursorSession && (
              <button
                className="w-5 h-5 rounded-md bg-red-50 dark:bg-red-900/20 flex items-center justify-center active:scale-95 transition-transform opacity-70 ml-1"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSession(
                    project.name,
                    sessionId,
                    sessionName,
                    session.__provider || 'claude'
                  );
                }}
                onTouchEnd={handleTouchClick(() =>
                  onDeleteSession(
                    project.name,
                    sessionId,
                    sessionName,
                    session.__provider || 'claude'
                  )
                )}
              >
                <Trash2 className="w-2.5 h-2.5 text-red-600 dark:text-red-400" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Session Item */}
      <div className="hidden md:block">
        <Button
          variant="ghost"
          className={cn(
            'w-full justify-start p-2 h-auto font-normal text-left hover:bg-accent/50 transition-colors duration-200',
            selectedSessionId === sessionId &&
              'bg-primary/15 text-primary border-l-2 border-primary font-medium'
          )}
          onClick={() => onSessionClick(session, project.name)}
          onTouchEnd={handleTouchClick(() => onSessionClick(session, project.name))}
        >
          <div className="flex items-start gap-2 min-w-0 w-full">
            {isCursorSession ? (
              <CursorLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
            ) : isCodexSession ? (
              <CodexLogo className="w-3 h-3 mt-0.5 flex-shrink-0" />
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
                {messageCount > 0 && (
                  <Badge
                    variant="secondary"
                    className="text-xs px-1 py-0 ml-auto group-hover:opacity-0 transition-opacity"
                  >
                    {messageCount}
                  </Badge>
                )}
                <span className="ml-1 opacity-70 group-hover:opacity-0 transition-opacity">
                  {isCursorSession ? (
                    <CursorLogo className="w-3 h-3" />
                  ) : isCodexSession ? (
                    <CodexLogo className="w-3 h-3" />
                  ) : (
                    <ClaudeLogo className="w-3 h-3" />
                  )}
                </span>
              </div>
            </div>
          </div>
        </Button>
        {!isCursorSession && (
          <div className="absolute right-2 top-1/2 transform -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all duration-200">
            {editingSession === sessionId && !isCodexSession ? (
              <>
                <input
                  type="text"
                  value={editingSessionName || ''}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    onEditingSessionNameChange(e.target.value)
                  }
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      onUpdateSessionSummary(project.name, sessionId, editingSessionName || '');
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
                    onUpdateSessionSummary(project.name, sessionId, editingSessionName || '');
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
              </>
            ) : (
              <>
                {!isCodexSession && (
                  <button
                    className="w-6 h-6 bg-gray-50 hover:bg-gray-100 dark:bg-gray-900/20 dark:hover:bg-gray-900/40 rounded flex items-center justify-center"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartEditingSession(session);
                    }}
                    title={t('tooltips.editSessionName')}
                  >
                    <Edit2 className="w-3 h-3 text-gray-600 dark:text-gray-400" />
                  </button>
                )}
                <button
                  className="w-6 h-6 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 rounded flex items-center justify-center"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSession(
                      project.name,
                      sessionId,
                      sessionName,
                      session.__provider || 'claude'
                    );
                  }}
                  title={t('tooltips.deleteSession')}
                >
                  <Trash2 className="w-3 h-3 text-red-600 dark:text-red-400" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SessionItem;
