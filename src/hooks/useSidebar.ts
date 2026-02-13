/**
 * Sidebar hooks consolidation
 * Contains: useSidebarState, useSidebarProps
 */

import { useState, useEffect } from 'react';

import type {
  ContextMenuState,
  CopyToastState,
  DeleteMultiSessionsConfirmation,
} from '../types/hooks';
import type { Dispatch, SetStateAction } from 'react';

export interface UseSidebarReturn {
  expandedProjects: any;
  setExpandedProjects: any;
  editingProject: any;
  setEditingProject: any;
  showNewProject: boolean;
  setShowNewProject: Dispatch<SetStateAction<boolean>>;
  editingName: any;
  setEditingName: any;
  projectSortOrder: any;
  setProjectSortOrder: any;
  isRefreshing: any;
  setIsRefreshing: Dispatch<SetStateAction<boolean>>;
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
  deleteAllSessionsConfirmation: DeleteMultiSessionsConfirmation | null;
  setDeleteAllSessionsConfirmation: Dispatch<
    SetStateAction<DeleteMultiSessionsConfirmation | null>
  >;
  contextMenu: any;
  setContextMenu: any;
  copyToast: any;
  setCopyToast: any;
}

// ============================================================
// useSidebarState
// ============================================================

export const useSidebarState = (): UseSidebarReturn => {
  const [expandedProjects, setExpandedProjects] = useState<any>(new Set());
  const [editingProject, setEditingProject] = useState<any>(null);
  const [showNewProject, setShowNewProject] = useState<boolean>(false);
  const [editingName, setEditingName] = useState<any>('');
  const [projectSortOrder, setProjectSortOrder] = useState<any>('name');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [editingSession, setEditingSession] = useState<any>(null);
  const [editingSessionName, setEditingSessionName] = useState<any>('');
  const [generatingSummary, setGeneratingSummary] = useState<any>({});
  const [searchFilter, setSearchFilter] = useState<any>('');
  const [deletingProjects, setDeletingProjects] = useState<any>(new Set());
  const [deleteConfirmation, setDeleteConfirmation] = useState<any>(null);
  const [sessionDeleteConfirmation, setSessionDeleteConfirmation] = useState<any>(null);
  const [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation] =
    useState<DeleteMultiSessionsConfirmation | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [copyToast, setCopyToast] = useState<CopyToastState | null>(null);

  // Load project sort order from settings
  useEffect(() => {
    const loadSortOrder = () => {
      try {
        const savedSettings = localStorage.getItem('claude-settings');
        if (savedSettings) {
          const settings = JSON.parse(savedSettings);
          setProjectSortOrder(settings.projectSortOrder || 'name');
        }
      } catch (_error) {
        console.error('Error loading sort order:', _error);
      }
    };

    loadSortOrder();

    const handleStorageChange = (e: StorageEvent) => {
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
    contextMenu,
    setContextMenu,
    copyToast,
    setCopyToast,
  };
};

// ============================================================
// useSidebarProps
// ============================================================

interface UseSidebarPropsArgs {
  projects: any[];
  selectedProject: any;
  selectedSession: any;
  handleProjectSelect: any;
  handleSessionSelect: any;
  handleNewSession: any;
  handleSessionDeleteWrapper: any;
  handleProjectDelete: any;
  isLoadingProjects: boolean;
  loadingProgress?: number;
  wsLoadingProgress?: number;
  handleSidebarRefresh: any;
  setShowSettings: any;
  updateAvailable: boolean;
  latestVersion: string;
  currentVersion: string;
  releaseInfo: any;
  setShowVersionModal: any;
  isPWA: boolean;
  isMobile: boolean;
  setSidebarVisible: any;
  activeSessions: Set<string>;
  additionalSessions: Record<string, any[]>;
  loadingSessions: Record<string, boolean>;
  initialSessionsLoaded: Set<string>;
  currentTime: Date;
  loadMoreSessions: (project: any) => Promise<void>;
}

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
  setSidebarVisible,
  activeSessions,
  additionalSessions,
  loadingSessions,
  initialSessionsLoaded,
  currentTime,
  loadMoreSessions,
}: UseSidebarPropsArgs) {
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
    onToggleSidebar: () => setSidebarVisible(false),
    activeSessions,
    additionalSessions,
    loadingSessions,
    initialSessionsLoaded,
    currentTime,
    loadMoreSessions,
  };

  return { sidebarProps };
}
