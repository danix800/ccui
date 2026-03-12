import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface UseURLManagementReturn {
  sessionId: string | undefined;
  searchParams: URLSearchParams;
}

/**
 * Hook for managing URL parameters and session routing
 * Handles project and session selection from URL parameters
 */
interface UseURLManagementProps {
  projects: ProjectViewModel[];
  selectedProject: ProjectViewModel | null;
  setSelectedProject: (project: ProjectViewModel) => void;
  setSelectedSession: (session: SessionListItem | null) => void;
  selectedSession: SessionListItem | null;
  setActiveTab: (tab: string) => void;
  additionalSessions: Record<string, SessionListItem[]>;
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

  const createPlaceholderSession = (input: {
    project: ProjectViewModel;
    sessionId: string;
    summary: string;
    provider?: SessionListItem['provider'];
  }): SessionListItem => {
    const { project, sessionId, summary, provider = 'claude' } = input;
    return {
      id: sessionId,
      session_id: sessionId,
      provider_session_id: null,
      provider,
      summary,
      lastActivity: new Date(0).toISOString(),
      messageCount: 0,
      projectPath: project.path,
      projectName: project.name,
    };
  };

  // Handle URL parameters for project/session selection
  useEffect(() => {
    const projectParam = searchParams.get('project');
    const sessionParam = searchParams.get('session');

    if (projectParam && projects.length > 0) {
      // Find the project by path
      const project = projects.find((p) => p.name === projectParam || p.path === projectParam);

      if (project) {
        setSelectedProject(project);

        if (sessionParam) {
          // Search in all session types
          const allSessions = [
            ...(project.sessions || []),
            ...(additionalSessions[project.name] || []),
          ];

          // Find the session
          const session = allSessions.find((s) => s.id === sessionParam);

          if (session) {
            setSelectedSession(session);
          } else {
            // Session not in loaded list - create minimal session object
            // The ChatInterface will load the full session when rendered.
            setSelectedSession(
              createPlaceholderSession({ project, sessionId: sessionParam, summary: 'Loading...' })
            );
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
            ...(project.sessions || []),
            ...(additionalSessions[project.name] || []),
          ];

          const session = candidates.find((s) => s.id === sessionId);
          if (session) {
            setSelectedProject(project);
            setSelectedSession(session);
            setActiveTab('chat');
            return;
          }
        }

        // If session not found, it might be a newly created session
        // Just navigate to it and it will be found when the sidebar refreshes
        // Don't redirect to home, let the session load naturally

        // Try to handle newly created sessions that aren't in the projects list yet
        const pendingSessionId =
          sessionStorage.getItem('pendingAppSessionId') ||
          sessionStorage.getItem('pendingSessionId');
        if (
          sessionId &&
          (sessionId === pendingSessionId ||
            sessionId.startsWith('new-session-') ||
            sessionId.startsWith('app-'))
        ) {
          // It's a new session we just created or are creating
          // Construct a temporary session object to keep the UI stable
          if (!selectedSession || selectedSession.id !== sessionId) {
            // Find the project based on the current URL or previous selection
            const projectParam = searchParams.get('project');
            const currentProject =
              selectedProject ||
              (projectParam
                ? projects.find((p) => p.name === projectParam || p.path === projectParam)
                : null);

            if (currentProject) {
              setSelectedProject(currentProject);
              setSelectedSession(
                createPlaceholderSession({
                  project: currentProject,
                  sessionId,
                  summary: 'New Session',
                  provider: 'claude',
                })
              );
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
    searchParams,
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
