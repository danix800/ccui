/**
 * Sidebar hooks consolidation
 * Contains: useSidebarState, useSidebarProps
 */

import { useState, useEffect, useRef } from 'react';


interface UseSidebarReturn {
  expandedProjects: any;
  setExpandedProjects: any;
  editingProject: any;
  setEditingProject: any;
  showNewProject: any;
  setShowNewProject: any;
  editingName: any;
  setEditingName: any;
  loadingSessions: any;
  setLoadingSessions: any;
  additionalSessions: any;
  setAdditionalSessions: any;
  initialSessionsLoaded: any;
  setInitialSessionsLoaded: any;
  currentTime: any;
  setCurrentTime: any;
  projectSortOrder: any;
  setProjectSortOrder: any;
  isRefreshing: any;
  setIsRefreshing: any;
  editingSession: any;
  setEditingSession: any;
  editingSessionName: any;
  setEditingSessionName: any;
  generatingSummary: any;
  setGeneratingSummary: any;
  searchFilter: any;
  setSearchFilter: any;
  deletingProjects: any;
  setDeletingProjects: any;
  deleteConfirmation: any;
  setDeleteConfirmation: any;
  sessionDeleteConfirmation: any;
  setSessionDeleteConfirmation: any;
  deleteAllSessionsConfirmation: any;
  setDeleteAllSessionsConfirmation: any;
  activeSessions: any;
  setActiveSessions: any;
  contextMenu: any;
  setContextMenu: any;
  copyToast: any;
  setCopyToast: any;
}

// ============================================================
// useSidebarState
// ============================================================

export const useSidebarState = (projects) => {
  const [expandedProjects, setExpandedProjects] = useState<any>(new Set());
  const [editingProject, setEditingProject] = useState<any>(null);
  const [showNewProject, setShowNewProject] = useState<any>(false);
  const [editingName, setEditingName] = useState<any>('');
  const [loadingSessions, setLoadingSessions] = useState<any>({});
  const [additionalSessions, setAdditionalSessions] = useState<any>({});
  const [initialSessionsLoaded, setInitialSessionsLoaded] = useState<any>(new Set());
  const [currentTime, setCurrentTime] = useState<any>(new Date());
  const [projectSortOrder, setProjectSortOrder] = useState<any>('name');
  const [isRefreshing, setIsRefreshing] = useState<any>(false);
  const [editingSession, setEditingSession] = useState<any>(null);
  const [editingSessionName, setEditingSessionName] = useState<any>('');
  const [generatingSummary, setGeneratingSummary] = useState<any>({});
  const [searchFilter, setSearchFilter] = useState<any>('');
  const [deletingProjects, setDeletingProjects] = useState<any>(new Set());
  const [deleteConfirmation, setDeleteConfirmation] = useState<any>(null);
  const [sessionDeleteConfirmation, setSessionDeleteConfirmation] = useState<any>(null);
  const [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation] = useState<any>(null);
  const [activeSessions, setActiveSessions] = useState<any>({});
  const [contextMenu, setContextMenu] = useState<any>(null);
  const [copyToast, setCopyToast] = useState<any>(null);

  // Ref to track previous project names for stable comparison
  const prevProjectNamesRef = useRef<any>(null);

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
