import { Plus, ChevronDown } from 'lucide-react';
import React from 'react';

import SessionItem from '@/components/sidebar/components/SessionItem';
import { Button } from '@/components/ui/button';

import type { SessionData } from '@/types/hooks';
import type { TFunction } from '@/utils/sidebarUtils';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface ActiveSessionStatus {
  status: string;
  projectPath?: string;
  lastActivity?: string;
  lastUserInput?: string | null;
}

interface SessionsListProps {
  activeSessions?: Record<string, ActiveSessionStatus> | string[];
  currentTime: Date;
  editingSession?: string | null;
  editingSessionName?: string;
  formatTimeAgo?: (timestamp: string, currentTime: Date, t: TFunction) => string;
  getAllSessions: (project: ProjectViewModel) => SessionListItem[];
  handleTouchClick?: (handler: () => void) => (e: React.TouchEvent) => void;
  initialSessionsLoaded: Record<string, boolean>;
  loadMoreSessions: (projectName: string) => void;
  loadingSessions: Record<string, boolean>;
  onCancelEditingSession: () => void;
  onDeleteSession: (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider: string
  ) => void;
  onEditingSessionNameChange: (name: string) => void;
  onNewSession: (projectName: string) => void;
  onProjectSelect: (project: ProjectViewModel) => void;
  onSessionClick: (session: SessionListItem, projectName: string) => void;
  onStartEditingSession: (session: SessionListItem) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, newSummary: string) => void;
  processSessionData: (session: SessionListItem) => SessionData;
  project: ProjectViewModel;
  selectedSession?: SessionListItem | null;
  t: TFunction;
}

const SessionsList: React.FC<SessionsListProps> = ({
  project,
  initialSessionsLoaded,
  loadingSessions,
  getAllSessions,
  selectedSession,
  activeSessions: _activeSessions,
  currentTime,
  editingSession,
  editingSessionName,
  onSessionClick,
  onDeleteSession,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
  onProjectSelect,
  handleTouchClick,
  loadMoreSessions,
  onNewSession,
  processSessionData,
  formatTimeAgo,
  t,
}) => {
  const sessions = getAllSessions(project);

  return (
    <div data-testid="sessions-list" className="ml-3 space-y-1 border-l border-border pl-3">
      {!initialSessionsLoaded[project.name] ? (
        // Loading skeleton for sessions
        Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="p-2 rounded-md">
            <div className="flex items-start gap-2">
              <div className="w-3 h-3 bg-muted rounded-full animate-pulse mt-0.5" />
              <div className="flex-1 space-y-1">
                <div
                  className="h-3 bg-muted rounded animate-pulse"
                  style={{ width: `${60 + i * 15}%` }}
                />
                <div className="h-2 bg-muted rounded animate-pulse w-1/2" />
              </div>
            </div>
          </div>
        ))
      ) : sessions.length === 0 && !loadingSessions[project.name] ? (
        <div className="py-2 px-3 text-left">
          <p className="text-xs text-muted-foreground">{t('sessions.noSessions')}</p>
        </div>
      ) : (
        sessions.map((session: SessionListItem) => {
          const sessionData = processSessionData(session);

          return (
            <SessionItem
              key={session.id}
              session={session}
              project={project}
              sessionData={sessionData}
              selectedSession={selectedSession}
              currentTime={currentTime}
              onSessionClick={onSessionClick}
              onDeleteSession={onDeleteSession}
              handleTouchClick={handleTouchClick || ((h) => () => h())}
              formatTimeAgo={formatTimeAgo || ((ts) => ts)}
              onProjectSelect={onProjectSelect}
              t={t}
              editingSession={editingSession}
              editingSessionName={editingSessionName}
              onEditingSessionNameChange={onEditingSessionNameChange}
              onUpdateSessionSummary={onUpdateSessionSummary}
              onStartEditingSession={onStartEditingSession}
              onCancelEditingSession={onCancelEditingSession}
            />
          );
        })
      )}

      {/* Load More Sessions */}
      {project.sessionMeta?.hasMore !== false && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-center gap-2 mt-2 text-muted-foreground"
          onClick={() => loadMoreSessions(project.name)}
          disabled={loadingSessions[project.name]}
        >
          {loadingSessions[project.name] ? (
            <>
              <div className="w-3 h-3 animate-spin rounded-full border border-muted-foreground border-t-transparent" />
              {t('sessions.loading')}
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" />
              {t('sessions.showMore')}
            </>
          )}
        </Button>
      )}

      {/* Mobile New SessionListItem Button */}
      <div className="md:hidden px-3 pb-2">
        <button
          data-testid="new-session-button"
          className="w-full h-8 bg-primary hover:bg-primary/90 text-primary-foreground rounded-md flex items-center justify-center gap-2 text-xs font-medium active:scale-[0.98] transition-all duration-150"
          onClick={() => onNewSession(project.name)}
        >
          <Plus className="w-3 h-3" />
          {t('sessions.newSession')}
        </button>
      </div>

      {/* Desktop New SessionListItem Button */}
      <div className="pb-2 pr-2">
        <Button
          data-testid="new-session-button"
          variant="default"
          size="sm"
          className="hidden md:flex w-full justify-start gap-2 mt-1 h-8 text-xs font-medium bg-primary hover:bg-primary/90 text-primary-foreground transition-colors"
          onClick={() => onNewSession(project.name)}
        >
          <Plus className="w-3 h-3" />
          {t('sessions.newSession')}
        </Button>
      </div>
    </div>
  );
};

export default SessionsList;
