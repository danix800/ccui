import { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Custom hook for managing session state and operations
 * Handles session selection, creation, deletion, and protection system
 */
export const useSessions = (projects, selectedProject) => {
  const navigate = useNavigate();
  const [selectedSession, setSelectedSession] = useState(null);

  // Session Protection System: Track sessions with active conversations to prevent
  // automatic project updates from interrupting ongoing chats. When a user sends
  // a message, the session is marked as "active" and project updates are paused
  // until the conversation completes or is aborted.
  const [activeSessions, setActiveSessions] = useState(new Set()); // Track sessions with active conversations

  // Processing Sessions: Track which sessions are currently thinking/processing
  // This allows us to restore the "Thinking..." banner when switching back to a processing session
  const [processingSessions, setProcessingSessions] = useState(new Set());

  // Global session statuses for title display
  const [sessionStatuses, setSessionStatuses] = useState({});

  const handleSessionSelect = useCallback((session, isSplitEnabled, activeTab, isMobile, setSidebarOpen) => {
    // When split mode is enabled, route to focused panel instead of global state
    if (isSplitEnabled && activeTab === 'chat') {
      // This case is handled in the parent component with external selection
      return { isExternal: true };
    }

    setSelectedSession(session);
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

  const handleNewSession = useCallback((project, setActiveTab, isMobile, setSidebarOpen) => {
    setSelectedSession(null);
    setActiveTab('chat');
    navigate('/');
    if (isMobile) {
      setSidebarOpen(false);
    }
    return project;
  }, [navigate]);

  const handleSessionDelete = useCallback((sessionId, setProjects) => {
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
  const markSessionAsActive = useCallback((sessionId) => {
    if (sessionId) {
      setActiveSessions(prev => new Set([...prev, sessionId]));
    }
  }, []);

  // markSessionAsInactive: Called when conversation completes/aborts to re-enable project updates
  const markSessionAsInactive = useCallback((sessionId) => {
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
  const markSessionAsProcessing = useCallback((sessionId) => {
    if (sessionId) {
      setProcessingSessions(prev => new Set([...prev, sessionId]));
    }
  }, []);

  // markSessionAsNotProcessing: Called when Claude finishes thinking/processing
  const markSessionAsNotProcessing = useCallback((sessionId) => {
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
  const replaceTemporarySession = useCallback((realSessionId) => {
    if (realSessionId) {
      setActiveSessions(prev => {
        const newSet = new Set();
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

  const updateSelectedSessionFromProject = useCallback((projects, selectedProject) => {
    if (selectedSession && selectedProject) {
      const updatedSelectedProject = projects.find(p => p.name === selectedProject.name);
      if (updatedSelectedProject) {
        const allSessions = [
          ...(updatedSelectedProject.sessions || []),
          ...(updatedSelectedProject.codexSessions || []),
          ...(updatedSelectedProject.cursorSessions || [])
        ];
        const updatedSelectedSession = allSessions.find(s => s.id === selectedSession.id);
        if (!updatedSelectedSession) {
          setSelectedSession(null);
        }
      }
    }
  }, [selectedSession]);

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