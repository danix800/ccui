/**
 * Sidebar hooks consolidation
 * Contains: useSidebarState, useSidebarProps
 */

import { useState, useEffect, useRef } from 'react';

// ============================================================
// useSidebarState
// ============================================================

export const useSidebarState = (projects) => {
  const [expandedProjects, setExpandedProjects] = useState(new Set());
  const [editingProject, setEditingProject] = useState(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [editingName, setEditingName] = useState('');
  const [loadingSessions, setLoadingSessions] = useState({});
  const [additionalSessions, setAdditionalSessions] = useState({});
  const [initialSessionsLoaded, setInitialSessionsLoaded] = useState(new Set());
  const [currentTime, setCurrentTime] = useState(new Date());
  const [projectSortOrder, setProjectSortOrder] = useState('name');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [editingSession, setEditingSession] = useState(null);
  const [editingSessionName, setEditingSessionName] = useState('');
  const [generatingSummary, setGeneratingSummary] = useState({});
  const [searchFilter, setSearchFilter] = useState('');
  const [deletingProjects, setDeletingProjects] = useState(new Set());
  const [deleteConfirmation, setDeleteConfirmation] = useState(null);
  const [sessionDeleteConfirmation, setSessionDeleteConfirmation] = useState(null);
  const [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation] = useState(null);
  const [activeSessions, setActiveSessions] = useState({});
  const [contextMenu, setContextMenu] = useState(null);
  const [copyToast, setCopyToast] = useState(null);

  // Ref to track previous project names for stable comparison
  const prevProjectNamesRef = useRef(null);

  // Auto-update timestamps every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);

    return () => clearInterval(timer);
  }, []);

  // Clear additional sessions when projects list changes
  useEffect(() => {
    const currentProjectNames = projects.map(p => p.name).sort().join(',');

    if (prevProjectNamesRef.current !== null && prevProjectNamesRef.current !== currentProjectNames) {
      setAdditionalSessions({});
      setInitialSessionsLoaded(new Set());
    }

    prevProjectNamesRef.current = currentProjectNames;
  }, [projects]);

  // Mark sessions as loaded when projects come in
  useEffect(() => {
    if (projects.length > 0) {
      setInitialSessionsLoaded(prev => {
        const projectNamesToAdd = [];
        projects.forEach(project => {
          if (project.sessions && project.sessions.length >= 0 && !prev.has(project.name)) {
            projectNamesToAdd.push(project.name);
          }
        });

        if (projectNamesToAdd.length === 0) {
          return prev;
        }

        const newLoaded = new Set(prev);
        projectNamesToAdd.forEach(name => newLoaded.add(name));
        return newLoaded;
      });
    }
  }, [projects]);

  // Load project sort order from settings
  useEffect(() => {
    const loadSortOrder = () => {
      try {
        const savedSettings = localStorage.getItem('claude-settings');
        if (savedSettings) {
          const settings = JSON.parse(savedSettings);
          setProjectSortOrder(settings.projectSortOrder || 'name');
        }
      } catch (error) {
        console.error('Error loading sort order:', error);
      }
    };

    loadSortOrder();

    const handleStorageChange = (e) => {
      if (e.key === 'claude-settings') {
        loadSortOrder();
      }
    };

    window.addEventListener('storage', handleStorageChange);

    const checkInterval = setInterval(() => {
      if (document.hasFocus()) {
        loadSortOrder();
      }
    }, 1000);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      clearInterval(checkInterval);
    };
  }, []);

  return {
    expandedProjects,
    setExpandedProjects,
    editingProject,
    setEditingProject,
    showNewProject,
    setShowNewProject,
    editingName,
    setEditingName,
    loadingSessions,
    setLoadingSessions,
    additionalSessions,
    setAdditionalSessions,
    initialSessionsLoaded,
    setInitialSessionsLoaded,
    currentTime,
    setCurrentTime,
    projectSortOrder,
    setProjectSortOrder,
    isRefreshing,
    setIsRefreshing,
    editingSession,
    setEditingSession,
    editingSessionName,
    setEditingSessionName,
    generatingSummary,
    setGeneratingSummary,
    searchFilter,
    setSearchFilter,
    deletingProjects,
    setDeletingProjects,
    deleteConfirmation,
    setDeleteConfirmation,
    sessionDeleteConfirmation,
    setSessionDeleteConfirmation,
    deleteAllSessionsConfirmation,
    setDeleteAllSessionsConfirmation,
    activeSessions,
    setActiveSessions,
    contextMenu,
    setContextMenu,
    copyToast,
    setCopyToast
  };
};

// ============================================================
// useSidebarProps
// ============================================================

/**
 * Hook for organizing Sidebar component props
 * Groups sidebar-related props for both desktop and mobile sidebars
 */
export function useSidebarProps({
  projects,
  selectedProject,
  selectedSession,
  handleProjectSelect,
  handleSessionSelect,
  handleNewSession,
  handleSessionDeleteWrapper,
  handleProjectDelete,
  isLoadingProjects,
  loadingProgress,
  wsLoadingProgress,
  handleSidebarRefresh,
  setShowSettings,
  updateAvailable,
  latestVersion,
  currentVersion,
  releaseInfo,
  setShowVersionModal,
  isPWA,
  isMobile,
  setSidebarVisible
}) {
  const sidebarProps = {
    projects,
    selectedProject,
    selectedSession,
    onProjectSelect: handleProjectSelect,
    onSessionSelect: handleSessionSelect,
    onNewSession: handleNewSession,
    onSessionDelete: handleSessionDeleteWrapper,
    onProjectDelete: handleProjectDelete,
    isLoading: isLoadingProjects,
    loadingProgress: loadingProgress || wsLoadingProgress,
    onRefresh: handleSidebarRefresh,
    onShowSettings: () => setShowSettings(true),
    updateAvailable,
    latestVersion,
    currentVersion,
    releaseInfo,
    onShowVersionModal: () => setShowVersionModal(true),
    isPWA,
    isMobile,
    onToggleSidebar: () => setSidebarVisible(false)
  };

  return { sidebarProps };
}
