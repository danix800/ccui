import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';

interface UseURLManagementReturn {
  sessionId: any;
  searchParams: any;
}

/**
 * Hook for managing URL parameters and session routing
 * Handles project and session selection from URL parameters
 */
interface UseURLManagementProps {
  projects: any[];
  selectedProject: any;
  setSelectedProject: (project: any) => void;
  setSelectedSession: (session: any) => void;
  selectedSession: any;
  setActiveTab: (tab: string) => void;
  additionalSessions: Record<string, any[]>;
}

/**
 * Hook for managing URL parameters and session routing
 * Handles project and session selection from URL parameters
 */
export function useURLManagement({
  projects,
  selectedProject,
  setSelectedProject,
  setSelectedSession,
  selectedSession,
  setActiveTab,
  additionalSessions = {},
}: UseURLManagementProps): UseURLManagementReturn {
  const { sessionId } = useParams();
  const [searchParams] = useSearchParams();

  // Handle URL parameters for project/session selection
  useEffect(() => {
    const projectParam = searchParams.get('project');
    const sessionParam = searchParams.get('session');

    if (projectParam && projects.length > 0) {
      // Find the project by path
      const project = projects.find((p) => p.name === projectParam || p.fullPath === projectParam);

      if (project) {
        setSelectedProject(project);

        if (sessionParam) {
          // Search in all session types
          const allSessions = [
            ...(project.sessions || []),
            ...(project.cursorSessions || []),
            ...(project.codexSessions || []),
            ...(additionalSessions[project.name] || []),
          ];

          // Find the session
          const session = allSessions.find((s: any) => s.id === sessionParam);

          if (session) {
            setSelectedSession({ ...session, __projectName: project.name });
          } else {
            // Session not in loaded list - create minimal session object
            // The ChatInterface will load the full session when rendered
            setSelectedSession({
              id: sessionParam,
              title: 'Loading...',
              __fromSearch: true, // Mark as coming from search
              __projectName: project.name,
            });
          }
        }
      }
    }
  }, [searchParams, projects, setSelectedProject, setSelectedSession, additionalSessions]);

  // Handle URL-based session loading
  useEffect(() => {
    if (projects.length > 0) {
      if (sessionId) {
        // Skip if this session is already selected - prevents infinite re-renders
        if (selectedSession?.id === sessionId) {
          return;
        }

        // Find the session across all projects
        for (const project of projects) {
          const candidates = [
            ...(project.sessions || []).map((s: any) => ({ ...s, __provider: 'claude' as const })),
            ...((additionalSessions[project.name] || []) as any[]).map((s: any) => ({
              ...s,
              __provider: 'claude' as const,
            })),
            ...(project.cursorSessions || []).map((s: any) => ({
              ...s,
              __provider: 'cursor' as const,
            })),
            ...(project.codexSessions || []).map((s: any) => ({
              ...s,
              __provider: 'codex' as const,
            })),
          ];

          const session = candidates.find((s: any) => s.id === sessionId);
          if (session) {
            setSelectedProject(project);
            setSelectedSession({ ...session, __projectName: project.name });
            setActiveTab('chat');
            return;
          }
        }

        // If session not found, it might be a newly created session
        // Just navigate to it and it will be found when the sidebar refreshes
        // Don't redirect to home, let the session load naturally

        // Try to handle newly created sessions that aren't in the projects list yet
        const pendingSessionId = sessionStorage.getItem('pendingSessionId');
        if (sessionId && (sessionId === pendingSessionId || sessionId.startsWith('new-session-'))) {
          // It's a new session we just created or are creating
          // Construct a temporary session object to keep the UI stable
          if (!selectedSession || selectedSession.id !== sessionId) {
            // Find the project based on the current URL or previous selection
            const projectParam = searchParams.get('project');
            const currentProject =
              selectedProject ||
              (projectParam
                ? projects.find((p) => p.name === projectParam || p.fullPath === projectParam)
                : null);

            if (currentProject) {
              setSelectedProject(currentProject);
              setSelectedSession({
                id: sessionId,
                title: 'New Session',
                __provider: 'claude',
                __projectName: currentProject.name,
                status: 'active', // Assume active as we just created/navigated to it
              });
              setActiveTab('chat');
              return;
            }
          }
        }
      } else {
        // No sessionId in URL (root path) - clear selected session if one is selected
        // This handles the "New Session" case
        if (selectedSession) {
          setSelectedSession(null);
        }
      }
    }
  }, [
    sessionId,
    projects,
    selectedProject,
    selectedSession,
    setSelectedProject,
    setSelectedSession,
    setActiveTab,
    additionalSessions,
  ]);

  return {
    sessionId,
    searchParams,
  };
}
