/**
 * Sidebar hooks consolidation
 * Contains: useSidebarState
 */

import { useState, useEffect } from 'react';

import { createLogger } from '@/utils/logger';

const log = createLogger('useSidebar');

import type {
  ContextMenuState,
  CopyToastState,
  DeleteMultiSessionsConfirmation,
  SessionDeleteConfirmation,
} from '@/types/hooks';
import type { SessionProvider } from '@shared/models/core/session';
import type { Dispatch, SetStateAction } from 'react';

export type ProviderFilter = 'all' | SessionProvider;

export interface UseSidebarReturn {
  expandedProjects: Set<string>;
  setExpandedProjects: Dispatch<SetStateAction<Set<string>>>;
  editingProject: string | null;
  setEditingProject: Dispatch<SetStateAction<string | null>>;
  showNewProject: boolean;
  setShowNewProject: Dispatch<SetStateAction<boolean>>;
  editingName: string;
  setEditingName: Dispatch<SetStateAction<string>>;
  projectSortOrder: 'name' | 'date';
  setProjectSortOrder: Dispatch<SetStateAction<'name' | 'date'>>;
  isRefreshing: boolean;
  setIsRefreshing: Dispatch<SetStateAction<boolean>>;
  editingSession: string | null;
  setEditingSession: Dispatch<SetStateAction<string | null>>;
  editingSessionName: string;
  setEditingSessionName: Dispatch<SetStateAction<string>>;
  generatingSummary: Record<string, boolean>;
  setGeneratingSummary: Dispatch<SetStateAction<Record<string, boolean>>>;
  searchFilter: string;
  setSearchFilter: Dispatch<SetStateAction<string>>;
  deletingProjects: Set<string>;
  setDeletingProjects: Dispatch<SetStateAction<Set<string>>>;
  deleteConfirmation: DeleteMultiSessionsConfirmation | null;
  setDeleteConfirmation: Dispatch<SetStateAction<DeleteMultiSessionsConfirmation | null>>;
  sessionDeleteConfirmation: SessionDeleteConfirmation | null;
  setSessionDeleteConfirmation: Dispatch<SetStateAction<SessionDeleteConfirmation | null>>;
  deleteAllSessionsConfirmation: DeleteMultiSessionsConfirmation | null;
  setDeleteAllSessionsConfirmation: Dispatch<
    SetStateAction<DeleteMultiSessionsConfirmation | null>
  >;
  contextMenu: ContextMenuState | null;
  setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  copyToast: CopyToastState | null;
  setCopyToast: Dispatch<SetStateAction<CopyToastState | null>>;
  providerFilter: ProviderFilter;
  setProviderFilter: Dispatch<SetStateAction<ProviderFilter>>;
}

// ============================================================
// useSidebarState
// ============================================================

export const useSidebarState = (): UseSidebarReturn => {
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(() => new Set());
  const [editingProject, setEditingProject] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState<boolean>(false);
  const [editingName, setEditingName] = useState<string>('');
  const [projectSortOrder, setProjectSortOrder] = useState<'name' | 'date'>('name');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [editingSession, setEditingSession] = useState<string | null>(null);
  const [editingSessionName, setEditingSessionName] = useState<string>('');
  const [generatingSummary, setGeneratingSummary] = useState<Record<string, boolean>>({});
  const [searchFilter, setSearchFilter] = useState<string>(() => {
    try {
      return localStorage.getItem('sidebar-search-filter') || '';
    } catch {
      return '';
    }
  });
  const [deletingProjects, setDeletingProjects] = useState<Set<string>>(() => new Set());
  const [deleteConfirmation, setDeleteConfirmation] =
    useState<DeleteMultiSessionsConfirmation | null>(null);
  const [sessionDeleteConfirmation, setSessionDeleteConfirmation] =
    useState<SessionDeleteConfirmation | null>(null);
  const [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation] =
    useState<DeleteMultiSessionsConfirmation | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [copyToast, setCopyToast] = useState<CopyToastState | null>(null);
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>(() => {
    try {
      const saved = localStorage.getItem('sidebar-provider-filter');
      if (saved && ['all', 'claude', 'cursor', 'codex', 'opencode', 'dsh'].includes(saved)) {
        return saved as ProviderFilter;
      }
    } catch {
      // ignore
    }
    return 'all';
  });

  // Persist provider filter to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('sidebar-provider-filter', providerFilter);
    } catch {
      // ignore
    }
  }, [providerFilter]);

  // Persist search filter to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('sidebar-search-filter', searchFilter);
    } catch {
      // ignore
    }
  }, [searchFilter]);

  // Listen for global keyboard shortcut event to toggle new project dialog
  useEffect(() => {
    const handler = () => setShowNewProject((prev) => !prev);
    window.addEventListener('show-new-project', handler);
    return () => window.removeEventListener('show-new-project', handler);
  }, []);

  // Load project sort order from settings
  useEffect(() => {
    const loadSortOrder = () => {
      try {
        const savedSettings = localStorage.getItem('claude-settings');
        if (savedSettings) {
          const settings = JSON.parse(savedSettings) as { projectSortOrder?: 'name' | 'date' };
          const nextSortOrder =
            typeof settings.projectSortOrder === 'string' ? settings.projectSortOrder : null;
          setProjectSortOrder(nextSortOrder || 'name');
        }
      } catch (_error: unknown) {
        log.error('Error loading sort order', { err: _error });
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
    providerFilter,
    setProviderFilter,
  };
};
