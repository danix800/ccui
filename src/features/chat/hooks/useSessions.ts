import { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../utils/api';

interface Session {
  id: string;
  name?: string;
  projectPath?: string;
  __projectName?: string;
  __currentProjectName?: string;
  [key: string]: any;
}

interface Project {
  name: string;
  sessions?: Session[];
  sessionMeta?: {
    total?: number;
    hasMore?: boolean;
    [key: string]: any;
  };
  [key: string]: any;
}

interface SessionStatus {
  status: string;
  projectPath?: string;
  lastActivity?: string;
  lastUserInput?: string | null;
}

interface SessionSelectResult {
  isExternal: boolean;
  activeTab?: string;
}

interface UseSessionsReturn {
  selectedSession: Session | null;
  setSelectedSession: React.Dispatch<React.SetStateAction<Session | null>>;
  activeSessions: Set<string>;
  processingSessions: Set<string>;
  sessionStatuses: Record<string, SessionStatus>;
  setSessionStatuses: React.Dispatch<React.SetStateAction<Record<string, SessionStatus>>>;
  handleSessionSelect: (
    session: Session,
    isSplitEnabled: boolean,
    activeTab: string,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => SessionSelectResult;
  handleNewSession: (
    project: Project,
    setActiveTab: (tab: string) => void,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => Project;
  handleSessionDelete: (sessionId: string, setProjects: React.Dispatch<React.SetStateAction<Project[]>>) => void;
  markSessionAsActive: (sessionId: string) => void;
  markSessionAsInactive: (sessionId: string) => void;
  markSessionAsProcessing: (sessionId: string) => void;
  markSessionAsNotProcessing: (sessionId: string) => void;
  replaceTemporarySession: (realSessionId: string) => void;
  updateSelectedSessionFromProject: (projects: Project[], selectedProject: Project | null) => void;
}

/**
 * Custom hook for managing session state and operations
 * Handles session selection, creation, deletion, and protection system
 */
export const useSessions = (
  projects: Project[],
  selectedProject: Project | null
): UseSessionsReturn => {
  const navigate = useNavigate();
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);

  // Session Protection System: Track sessions with active conversations to prevent
  // automatic project updates from interrupting ongoing chats. When a user sends
  // a message, the session is marked as "active" and project updates are paused
  // until the conversation completes or is aborted.
  const [activeSessions, setActiveSessions] = useState<Set<string>>(new Set()); // Track sessions with active conversations

  // Processing Sessions: Track which sessions are currently thinking/processing
  // This allows us to restore the "Thinking..." banner when switching back to a processing session
  const [processingSessions, setProcessingSessions] = useState<Set<string>>(new Set());

  // Global session statuses for title display
  const [sessionStatuses, setSessionStatuses] = useState<Record<string, SessionStatus>>({});

  const handleSessionSelect = useCallback((
    session: Session,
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
      sessionStorage.setItem('cursorSessionId', session.id);
    }

    // Only close sidebar on mobile if switching to a different project
    if (isMobile) {
      const sessionProjectName = session.__projectName;
      const currentProjectName = session.__currentProjectName;

      // Close sidebar if clicking a session from a different project
      // Keep it open if clicking a session from the same project
      if (sessionProjectName !== currentProjectName) {
        setSidebarOpen(false);
      }
    }

    navigate(`/session/${session.id}`);
    return { isExternal: false, activeTab: newActiveTab };
  }, [navigate]);

  const handleNewSession = useCallback((
    project: Project,
    setActiveTab: (tab: string) => void,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ): Project => {
    setActiveTab('chat');
    navigate('/');
    if (isMobile) {
      setSidebarOpen(false);
    }
    return project;
  }, [navigate]);

  const handleSessionDelete = useCallback((
    sessionId: string,
    setProjects: React.Dispatch<React.SetStateAction<Project[]>>
  ): void => {
    // If the deleted session was currently selected, clear it
    if (selectedSession?.id === sessionId) {
      setSelectedSession(null);
      navigate('/');
    }

    // Update projects state locally instead of full refresh
    setProjects(prevProjects =>
      prevProjects.map(project => ({
        ...project,
        sessions: project.sessions?.filter(session => session.id !== sessionId) || [],
        sessionMeta: {
          ...project.sessionMeta,
          total: Math.max(0, (project.sessionMeta?.total || 0) - 1)
        }
      }))
    );
  }, [selectedSession, navigate]);

  // Session Protection Functions: Manage the lifecycle of active sessions

  // markSessionAsActive: Called when user sends a message to mark session as protected
  // This includes both real session IDs and temporary "new-session-*" identifiers
  const markSessionAsActive = useCallback((sessionId: string): void => {
    if (sessionId) {
      setActiveSessions(prev => new Set([...prev, sessionId]));
    }
  }, []);

  // markSessionAsInactive: Called when conversation completes/aborts to re-enable project updates
  const markSessionAsInactive = useCallback((sessionId: string): void => {
    if (sessionId) {
      setActiveSessions(prev => {
        const newSet = new Set(prev);
        newSet.delete(sessionId);
        return newSet;
      });
    }
  }, []);

  // Processing Session Functions: Track which sessions are currently thinking/processing

  // markSessionAsProcessing: Called when Claude starts thinking/processing
  const markSessionAsProcessing = useCallback((sessionId: string): void => {
    if (sessionId) {
      setProcessingSessions(prev => new Set([...prev, sessionId]));
    }
  }, []);

  // markSessionAsNotProcessing: Called when Claude finishes thinking/processing
  const markSessionAsNotProcessing = useCallback((sessionId: string): void => {
    if (sessionId) {
      setProcessingSessions(prev => {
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
      setActiveSessions(prev => {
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

  const updateSelectedSessionFromProject = useCallback((projects: Project[], selectedProject: Project | null): void => {
    // NOTE: This function intentionally does NOT clear selectedSession when a session
    // isn't found in project.sessions. Sessions loaded via "Load More" are stored in
    // additionalSessions (Sidebar state), not in project.sessions. Clearing selectedSession
    // here would break navigation to those sessions.
    //
    // Session cleanup (when sessions are deleted) is handled by handleSessionDelete
    // and server-side deletion callbacks, not by this function.
  }, []);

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
    updateSelectedSessionFromProject
  };
};

// ============================================================
// useSessionStatusPolling
// ============================================================

interface UseSessionStatusPollingProps {
  setSessionStatuses: React.Dispatch<React.SetStateAction<Record<string, SessionStatus>>>;
}

/**
 * Hook for polling session statuses
 * Manages fetching and updating session status information from the backend
 */
export function useSessionStatusPolling({ setSessionStatuses }: UseSessionStatusPollingProps): void {
  useEffect(() => {
    const fetchSessionStatuses = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const data = await response.json();
          // Convert array to map by sessionId
          const statusMap: Record<string, SessionStatus> = {};
          data.sessions.forEach((session: any) => {
            if (session.sessionId) {
              statusMap[session.sessionId] = {
                status: session.status,
                projectPath: session.projectPath,
                lastActivity: session.lastActivity,
                lastUserInput: session.lastUserInput || null
              };
            }
          });
          // Only update state if the data has actually changed
          setSessionStatuses(prev => {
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
              if (!prevSession ||
                  prevSession.status !== newSession.status ||
                  prevSession.lastUserInput !== newSession.lastUserInput) {
                return statusMap;
              }
            }
            // No changes, return previous reference to prevent re-render
            return prev;
          });
        }
      } catch (error) {
        console.error('[App] Failed to fetch session statuses:', error);
      }
    };

    // Fetch immediately
    fetchSessionStatuses();

    // Set up polling interval
    const interval = setInterval(fetchSessionStatuses, 2000);

    return () => clearInterval(interval);
  }, [setSessionStatuses]);
}

// ============================================================
// useActiveSessionsTracking
// ============================================================

interface ActiveSessionData {
  status: string;
  projectPath: string;
  lastActivity: string;
}

/**
 * Hook for tracking active sessions in Sidebar
 * Fetches active sessions status periodically for quick lookup
 */
export const useActiveSessionsTracking = (
  setActiveSessions: React.Dispatch<React.SetStateAction<Record<string, ActiveSessionData>>>
): void => {
  // Fetch active sessions status periodically
  useEffect(() => {
    const fetchActiveSessions = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const data = await response.json();
          // Convert array to map by sessionId for quick lookup
          const sessionsMap: Record<string, ActiveSessionData> = {};
          data.sessions.forEach((session: any) => {
            if (session.sessionId) {
              sessionsMap[session.sessionId] = {
                status: session.status,
                projectPath: session.projectPath,
                lastActivity: session.lastActivity
              };
            }
          });
          setActiveSessions(sessionsMap);
        }
      } catch (error) {
        console.error('Error fetching active sessions:', error);
      }
    };

    // Fetch immediately and then every 2 seconds
    fetchActiveSessions();
    const timer = setInterval(fetchActiveSessions, 2000);

    return () => clearInterval(timer);
  }, [setActiveSessions]);
};