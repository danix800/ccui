import { Plus, ChevronDown } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import SessionItem from '@/components/sidebar/components/SessionItem';
import SessionLinksModal from '@/components/sidebar/SessionLinksModal';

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
  isPinned: (sessionId: string) => boolean;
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
  onTogglePin: (sessionId: string) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, newSummary: string) => void;
  pinnedMap: Record<string, number>;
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
  isPinned,
  onSessionClick,
  onDeleteSession,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
  onProjectSelect,
  onTogglePin,
  handleTouchClick,
  loadMoreSessions,
  onNewSession,
  pinnedMap,
  processSessionData,
  formatTimeAgo,
  t,
}) => {
  const rawSessions = getAllSessions(project);

  const [linksModalSession, setLinksModalSession] = useState<SessionListItem | null>(null);
  const [linkCountDeltas, setLinkCountDeltas] = useState<Record<string, number>>({});

  const handleManageLinks = useCallback((session: SessionListItem) => {
    setLinksModalSession(session);
  }, []);

  const handleLinkCountChange = useCallback(
    (delta: number) => {
      if (linksModalSession) {
        setLinkCountDeltas((prev) => ({
          ...prev,
          [linksModalSession.id]: (prev[linksModalSession.id] || 0) + delta,
        }));
      }
    },
    [linksModalSession]
  );

  // Sort: pinned sessions first (by lastActivity descending), then unpinned in original order
  const sessions = useMemo(() => {
    const pinned: SessionListItem[] = [];
    const unpinned: SessionListItem[] = [];
    for (const s of rawSessions) {
      if (s.id in pinnedMap) {
        pinned.push(s);
      } else {
        unpinned.push(s);
      }
    }
    pinned.sort((a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime());
    return [...pinned, ...unpinned];
  }, [rawSessions, pinnedMap]);

  // Keyboard shortcut: open links modal for the currently selected session
  useEffect(() => {
    const onManageLinksShortcut = () => {
      if (selectedSession && sessions.some((s) => s.id === selectedSession.id)) {
        setLinksModalSession(selectedSession);
      }
    };
    window.addEventListener('manage-session-links', onManageLinksShortcut);
    return () => window.removeEventListener('manage-session-links', onManageLinksShortcut);
  }, [selectedSession, sessions]);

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
          const delta = linkCountDeltas[session.id];
          const adjustedSession =
            delta != null
              ? { ...session, linkCount: Math.max(0, (session.linkCount || 0) + delta) }
              : session;

          return (
            <SessionItem
              key={session.id}
              session={adjustedSession}
              project={project}
              sessionData={sessionData}
              selectedSession={selectedSession}
              currentTime={currentTime}
              isPinned={isPinned(session.id)}
              onSessionClick={onSessionClick}
              onDeleteSession={onDeleteSession}
              onManageLinks={handleManageLinks}
              onTogglePin={onTogglePin}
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

      {/* Actions row: Load More + New Session */}
      <div className="flex items-center gap-1.5 pb-2 pr-2 mt-1">
        {project.sessionMeta?.hasMore !== false && (
          <button
            className="flex-1 h-7 border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-700 dark:hover:text-gray-300 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium disabled:opacity-50 transition-all duration-150"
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
          </button>
        )}

        <button
          data-testid="new-session-button"
          className="flex-1 h-7 border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-700 dark:hover:text-gray-300 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium active:scale-[0.98] transition-all duration-150"
          onClick={() => onNewSession(project.name)}
        >
          <Plus className="w-3 h-3" />
          {t('sessions.newSession')}
        </button>
      </div>

      {/* Session Links Modal */}
      {linksModalSession && (
        <SessionLinksModal
          session={linksModalSession}
          onClose={() => setLinksModalSession(null)}
          onSessionClick={(s) => onSessionClick(s, project.name)}
          onLinkCountChange={handleLinkCountChange}
        />
      )}
    </div>
  );
};

export default SessionsList;
