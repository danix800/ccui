import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { SessionListResultDtoSchema, ActiveSessionsResponseSchema } from '@shared/models';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

const log = createLogger('useSessions');

export interface SessionStatus {
  status: string;
  // | 'running'
  // | 'waiting_input'
  // | 'idle'
  // | 'pending'
  // | 'active'
  // | 'paused'
  // | 'completed'
  // | 'failed'
  // | 'cancelled'
  // | 'error';
  projectPath?: string;
  lastActivity?: string;
  lastUserInput?: string | null;
}

interface SessionSelectResult {
  isExternal: boolean;
  activeTab?: string;
}

interface UseSessionsReturn {
  selectedSession: SessionListItem | null;
  setSelectedSession: React.Dispatch<React.SetStateAction<SessionListItem | null>>;
  activeSessions: Set<string>;
  processingSessions: Set<string>;
  sessionStatuses: Record<string, SessionStatus>;
  setSessionStatuses: React.Dispatch<React.SetStateAction<Record<string, SessionStatus>>>;
  handleSessionSelect: (
    session: SessionListItem,
    isSplitEnabled: boolean,
    activeTab: string,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => SessionSelectResult;
  handleNewSession: (
    project: ProjectViewModel,
    setActiveTab: (tab: string) => void,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => ProjectViewModel;
  handleSessionDelete: (
    sessionId: string,
    setProjects: React.Dispatch<React.SetStateAction<ProjectViewModel[]>>
  ) => void;
  markSessionAsActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  markSessionAsInactive: (sessionId: string) => void;
  markSessionAsProcessing: (sessionId: string) => void;
  markSessionAsNotProcessing: (sessionId: string) => void;
  replaceTemporarySession: (realSessionId: string) => void;
  additionalSessions: Record<string, SessionListItem[]>;
  loadingSessions: Record<string, boolean>;
  initialSessionsLoaded: Record<string, boolean>;
  currentTime: Date;
  loadMoreSessions: (project: ProjectViewModel) => Promise<void>;
  updateSelectedSessionFromProject: (
    projects: ProjectViewModel[],
    selectedProject: ProjectViewModel | null
  ) => void;
}

/**
 * Custom hook for managing session state and operations
 * Handles session selection, creation, deletion, and protection system
 */
export const useSessions = (
  projects: ProjectViewModel[],
  selectedProject: ProjectViewModel | null
): UseSessionsReturn => {
  const navigate = useNavigate();
  const [selectedSession, setSelectedSession] = useState<SessionListItem | null>(null);

  // Session protection system: Track sessions with active conversations to prevent
  // automatic project updates from interrupting ongoing chats. When a user sends
  // a message, the session is marked as "active" and project updates are paused
  // until the conversation completes or is aborted.
  const [activeSessions, setActiveSessions] = useState<Set<string>>(new Set()); // Track sessions with active conversations

  // Processing Sessions: Track which sessions are currently thinking/processing
  // This allows us to restore the "Thinking..." banner when switching back to a processing session
  const [processingSessions, setProcessingSessions] = useState<Set<string>>(new Set());

  // Global session statuses for title display
  const [sessionStatuses, setSessionStatuses] = useState<Record<string, SessionStatus>>({});

  // Additional sessions loaded via "Show More"
  const [additionalSessions, setAdditionalSessions] = useState<Record<string, SessionListItem[]>>(
    {}
  );
  const [loadingSessions, setLoadingSessions] = useState<Record<string, boolean>>({});
  const [initialSessionsLoaded, setInitialSessionsLoaded] = useState<Record<string, boolean>>({});
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  const prevProjectNamesRef = useRef<string | null>(null);

  // Auto-update timestamps every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);

    return () => clearInterval(timer);
  }, []);

  // Clear additional sessions when projects list changes
  useEffect(() => {
    const currentProjectNames = projects
      .map((p) => p.name)
      .sort()
      .join(',');

    if (
      prevProjectNamesRef.current !== null &&
      prevProjectNamesRef.current !== currentProjectNames
    ) {
      setAdditionalSessions({});
      setInitialSessionsLoaded({});
    }

    prevProjectNamesRef.current = currentProjectNames;
  }, [projects]);

  // Mark sessions as loaded when projects come in
  useEffect(() => {
    if (projects.length > 0) {
      setInitialSessionsLoaded((prev) => {
        const newLoaded = { ...prev };
        let changed = false;

        projects.forEach((project) => {
          if (project.sessions && project.sessions.length >= 0 && !prev[project.name]) {
            newLoaded[project.name] = true;
            changed = true;
          }
        });

        return changed ? newLoaded : prev;
      });
    }
  }, [projects]);

  const handleSessionSelect = useCallback(
    (
      session: SessionListItem,
      isSplitEnabled: boolean,
      activeTab: string,
      isMobile: boolean,
      setSidebarOpen: (open: boolean) => void
    ): SessionSelectResult => {
      // When split mode is enabled, route to focused panel instead of global state
      if (isSplitEnabled && activeTab === 'chat') {
        // This case is handled in the parent component with external selection
        return { isExternal: true };
      }

      // We rely on useURLManagement to update the session state based on the URL.
      // This prevents race conditions where selectedSession is updated before the URL,
      // causing useURLManagement to see a mismatch (State=New, URL=Old) and revert the state.

      // Only switch to chat tab when user explicitly selects a session
      // This prevents tab switching during automatic updates
      let newActiveTab = activeTab;
      if (activeTab !== 'git' && activeTab !== 'preview') {
        newActiveTab = 'chat';
      }

      // For Cursor sessions, we need to set the session ID differently
      // since they're persistent and not created by Claude
      const provider = localStorage.getItem('selected-provider') || 'claude';
      if (provider === 'cursor') {
        // Cursor sessions have persistent IDs
        const sessionId = session.id;
        sessionStorage.setItem('cursorSessionId', sessionId);
      }

      // Only close sidebar on mobile if switching to a different project
      if (isMobile) {
        // Close sidebar if clicking a session from a different project
        // Keep it open if clicking a session from the same project
        if (session.projectName !== selectedProject?.name) {
          setSidebarOpen(false);
        }
      }

      const sessionId = session.id;
      navigate(`/session/${sessionId}`);
      return { isExternal: false, activeTab: newActiveTab };
    },
    [navigate, selectedProject?.name]
  );

  const handleNewSession = useCallback(
    (
      project: ProjectViewModel,
      setActiveTab: (tab: string) => void,
      isMobile: boolean,
      setSidebarOpen: (open: boolean) => void
    ): ProjectViewModel => {
      setActiveTab('chat');
      navigate('/');
      if (isMobile) {
        setSidebarOpen(false);
      }
      return project;
    },
    [navigate]
  );

  const handleSessionDelete = useCallback(
    (
      sessionId: string,
      setProjects: React.Dispatch<React.SetStateAction<ProjectViewModel[]>>
    ): void => {
      // If the deleted session was currently selected, clear it
      const selectedId = selectedSession?.id;
      if (selectedId === sessionId) {
        setSelectedSession(null);
        navigate('/');
      }

      // Update projects state locally instead of full refresh
      setProjects((prevProjects) =>
        prevProjects.map((project) => ({
          ...project,
          sessions: project.sessions?.filter((session) => session.id !== sessionId) || [],
          sessionMeta: project.sessionMeta
            ? {
                ...project.sessionMeta,
                totalCount: Math.max(0, (project.sessionMeta.totalCount || 0) - 1),
              }
            : undefined,
        }))
      );
    },
    [selectedSession, navigate]
  );

  // Session protection functions: Manage the lifecycle of active sessions

  // markSessionAsActive: Called when user sends a message to mark session as protected
  // This includes both real session IDs and temporary "new-session-*" identifiers
  const markSessionAsActive = useCallback(
    (sessionId: string, context?: { projectName?: string; session?: SessionListItem }): void => {
      if (sessionId) {
        setActiveSessions((prev) => new Set([...prev, sessionId]));
      }

      // Optimistically upsert the session into the sidebar list so we don't need a full refresh
      // just to show a new chat entry.
      const projectName = context?.projectName;
      const session = context?.session;
      if (projectName && session) {
        setAdditionalSessions((prev) => {
          const existing = prev[projectName] || [];
          const next = [session, ...existing.filter((s) => s.id !== session.id)];
          return { ...prev, [projectName]: next };
        });
        setSelectedSession(session);
      }
    },
    []
  );

  // markSessionAsInactive: Called when conversation completes/aborts to re-enable project updates
  const markSessionAsInactive = useCallback((sessionId: string): void => {
    if (sessionId) {
      setActiveSessions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(sessionId);
        return newSet;
      });
    }
  }, []);

  // Processing session functions: Track which sessions are currently thinking/processing

  // markSessionAsProcessing: Called when Claude starts thinking/processing
  const markSessionAsProcessing = useCallback((sessionId: string): void => {
    if (sessionId) {
      setProcessingSessions((prev) => new Set([...prev, sessionId]));
    }
  }, []);

  // markSessionAsNotProcessing: Called when Claude finishes thinking/processing
  const markSessionAsNotProcessing = useCallback((sessionId: string): void => {
    if (sessionId) {
      setProcessingSessions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(sessionId);
        return newSet;
      });
    }
  }, []);

  // replaceTemporarySession: Called when WebSocket provides real session ID for new sessions
  // Removes temporary "new-session-*" identifiers and adds the real session ID
  // This maintains protection continuity during the transition from temporary to real session
  const replaceTemporarySession = useCallback((realSessionId: string): void => {
    if (realSessionId) {
      setActiveSessions((prev) => {
        const newSet = new Set<string>();
        // Keep all non-temporary sessions and add the real session ID
        for (const sessionId of prev) {
          if (!sessionId.startsWith('new-session-')) {
            newSet.add(sessionId);
          }
        }
        newSet.add(realSessionId);
        return newSet;
      });
    }
  }, []);

  const updateSelectedSessionFromProject = useCallback(
    (_projects: ProjectViewModel[], _selectedProject: ProjectViewModel | null): void => {
      // NOTE: This function intentionally does NOT clear selectedSession when a session
      // isn't found in project.sessions. Sessions loaded via "Load More" are stored in
      // additionalSessions (Sidebar state), not in project.sessions. Clearing selectedSession
      // here would break navigation to those sessions.
      //
      // Session cleanup (when sessions are deleted) is handled by handleSessionDelete
      // and server-side deletion callbacks, not by this function.
    },
    []
  );

  const loadMoreSessions = async (project: ProjectViewModel): Promise<void> => {
    // Check if we can load more sessions
    const canLoadMore = project.sessionMeta?.hasMore !== false;

    if (!canLoadMore || loadingSessions[project.name]) {
      return;
    }

    setLoadingSessions((prev) => ({ ...prev, [project.name]: true }));

    try {
      const currentSessionCount =
        (project.sessions?.length || 0) + (additionalSessions[project.name]?.length || 0);
      const response = await api.sessions(project.path, 5, currentSessionCount);

      if (response.ok) {
        const raw = await response.json();
        const parsed = SessionListResultDtoSchema.safeParse(raw);
        if (!parsed.success) {
          log.error('invalid sessions response', { err: parsed.error });
          return;
        }
        const result = parsed.data;

        // Store additional sessions locally
        setAdditionalSessions((prev) => ({
          ...prev,
          [project.name]: [...(prev[project.name] || []), ...result.sessions],
        }));

        // Update project metadata if needed
        if (result.hasMore === false && project.sessionMeta) {
          // Mark that there are no more sessions to load
          project.sessionMeta = { ...project.sessionMeta, hasMore: false };
        }
      }
    } catch (error) {
      log.error('error loading more sessions', { err: error });
    } finally {
      setLoadingSessions((prev) => ({ ...prev, [project.name]: false }));
    }
  };

  // Update selected session when projects change - moved from App.jsx
  useEffect(() => {
    updateSelectedSessionFromProject(projects, selectedProject);
  }, [projects, selectedProject, updateSelectedSessionFromProject]);

  return {
    selectedSession,
    setSelectedSession,
    activeSessions,
    processingSessions,
    sessionStatuses,
    setSessionStatuses,
    handleSessionSelect,
    handleNewSession,
    handleSessionDelete,
    markSessionAsActive,
    markSessionAsInactive,
    markSessionAsProcessing,
    markSessionAsNotProcessing,
    replaceTemporarySession,
    updateSelectedSessionFromProject,
    additionalSessions,
    loadingSessions,
    initialSessionsLoaded,
    currentTime,
    loadMoreSessions,
  };
};

// ============================================================
// useSessionStatusPolling
// ============================================================

interface UseSessionStatusPollingProps {
  setSessionStatuses: React.Dispatch<React.SetStateAction<Record<string, SessionStatus>>>;
  enabled?: boolean;
}

/**
 * Hook for polling session statuses
 * Manages fetching and updating session status information from the backend
 */
export function useSessionStatusPolling({
  setSessionStatuses,
  enabled = true,
}: UseSessionStatusPollingProps): void {
  const toOptionalIso = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
    return undefined;
  };

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const fetchSessionStatuses = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const raw = await response.json();
          const parsed = ActiveSessionsResponseSchema.safeParse(raw);
          if (!parsed.success) {
            log.error('invalid active sessions response', { err: parsed.error });
            return;
          }
          const data = parsed.data;

          // Convert array to map by sessionId
          const statusMap: Record<string, SessionStatus> = {};
          data.sessions.forEach((session) => {
            statusMap[session.sessionId] = {
              status: session.status || 'idle',
              projectPath: session.projectPath || undefined,
              lastActivity: toOptionalIso(session.lastActivity),
              lastUserInput: session.lastUserInput ?? null,
            };
          });
          // Only update state if the data has actually changed
          setSessionStatuses((prev) => {
            // Quick check: if session count differs, definitely changed
            const prevKeys = Object.keys(prev);
            const newKeys = Object.keys(statusMap);
            if (prevKeys.length !== newKeys.length) {
              return statusMap;
            }
            // Check if any session status actually changed
            for (const key of newKeys) {
              const prevSession = prev[key];
              const newSession = statusMap[key];
              if (
                !prevSession ||
                prevSession.status !== newSession.status ||
                prevSession.lastUserInput !== newSession.lastUserInput
              ) {
                return statusMap;
              }
            }
            // No changes, return previous reference to prevent re-render
            return prev;
          });
        }
      } catch (error) {
        log.error('failed to fetch session statuses', { err: error });
      }
    };

    // Fetch immediately
    fetchSessionStatuses();

    // Set up polling interval
    const interval = setInterval(fetchSessionStatuses, 10000);

    return () => clearInterval(interval);
  }, [enabled, setSessionStatuses]);
}
