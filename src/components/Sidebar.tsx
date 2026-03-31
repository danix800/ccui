import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import ActionButtons from '@/components/sidebar/ActionButtons';
import ProjectsList from '@/components/sidebar/ProjectsList';
import SearchFilter from '@/components/sidebar/SearchFilter';
import SidebarHeader from '@/components/sidebar/SidebarHeader';
import SidebarModals from '@/components/sidebar/SidebarModals';
import SidebarSettings from '@/components/sidebar/SidebarSettings';
import { useSessionManagement } from '@/features/chat/hooks/useSessionManagement';
import { useTaskMaster } from '@/features/taskmaster/contexts/useTaskMaster';
import { useTasksSettings } from '@/features/taskmaster/contexts/useTasksSettings';
import { useDeleteConfirmation } from '@/hooks/useDeleteConfirmation';
import { useContextMenu } from '@/hooks/useMenuOperations';
import { useStarredProjects, useProjectManagement } from '@/hooks/useProjects';
import { useSidebarState } from '@/hooks/useSidebar';
import { authenticatedFetch } from '@/utils/api';
import {
  getAllSessions,
  sortProjects,
  filterProjects,
  createTouchHandler,
} from '@/utils/sidebarUtils';

import type { SessionStatus } from '@/features/chat/hooks/useSessions';
import type { LoadingProgress } from '@/types/loading-progress';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface SidebarProps {
  isLoading?: boolean;
  isMobile?: boolean;
  isPWA?: boolean;
  loadingProgress?: LoadingProgress;
  onNewSession?: (projectName: string) => void;
  onProjectDelete?: (projectName: string) => void;
  onProjectSelect?: (project: ProjectViewModel) => void;
  onRefresh?: () => void;
  onSessionDelete?: (sessionId: string) => void;
  onSessionSelect?: (session: SessionListItem) => void;
  onShowSettings?: () => void;
  onToggleSidebar?: () => void;
  projects?: ProjectViewModel[];
  selectedProject?: ProjectViewModel | null;
  selectedSession?: SessionListItem | null;
  activeSessions?: Record<string, SessionStatus>;
  onAcknowledgeSession?: (sessionId: string) => void;
  additionalSessions: Record<string, SessionListItem[]>;
  loadingSessions: Record<string, boolean>;
  initialSessionsLoaded: Record<string, boolean>;
  currentTime: Date;
  loadMoreSessions: (project: ProjectViewModel) => Promise<void>;
}

const Sidebar: React.FC<SidebarProps> = ({
  projects,
  selectedProject,
  selectedSession,
  onProjectSelect,
  onSessionSelect,
  onNewSession,
  onSessionDelete,
  onProjectDelete,
  isLoading,
  loadingProgress,
  onRefresh,
  onShowSettings,
  isPWA,
  isMobile,
  onToggleSidebar,
  activeSessions,
  onAcknowledgeSession,
  additionalSessions,
  loadingSessions,
  initialSessionsLoaded,
  currentTime,
  loadMoreSessions,
}) => {
  const { t } = useTranslation('sidebar');

  type UseProjectManagementArgs = Parameters<typeof useProjectManagement>[0];
  type UseSessionManagementArgs = Parameters<typeof useSessionManagement>[0];

  // Custom hooks
  const sidebarState = useSidebarState();
  const { starredProjects, isProjectStarred, toggleStarProject } = useStarredProjects();

  // Project management
  const projectManagement = useProjectManagement({
    projects: (projects ?? []) as UseProjectManagementArgs['projects'],
    selectedProject: (selectedProject ?? null) as UseProjectManagementArgs['selectedProject'],
    selectedSession: (selectedSession ?? null) as UseProjectManagementArgs['selectedSession'],
    expandedProjects: sidebarState.expandedProjects,
    setExpandedProjects: sidebarState.setExpandedProjects,
    editingProject: sidebarState.editingProject,
    setEditingProject: sidebarState.setEditingProject,
    editingName: sidebarState.editingName,
    setEditingName: sidebarState.setEditingName,
    deleteConfirmation: sidebarState.deleteConfirmation,
    setDeleteConfirmation: sidebarState.setDeleteConfirmation,
    deletingProjects: sidebarState.deletingProjects,
    setDeletingProjects: sidebarState.setDeletingProjects,
    deleteAllSessionsConfirmation: sidebarState.deleteAllSessionsConfirmation,
    setDeleteAllSessionsConfirmation: sidebarState.setDeleteAllSessionsConfirmation,
    t: t as (key: string, fallback?: string) => string,
  });

  // Session management
  const sessionManagement = useSessionManagement({
    sessionDeleteConfirmation: sidebarState.sessionDeleteConfirmation,
    setSessionDeleteConfirmation: sidebarState.setSessionDeleteConfirmation,
    editingSession: sidebarState.editingSession,
    setEditingSession: sidebarState.setEditingSession,
    editingSessionName: sidebarState.editingSessionName,
    setEditingSessionName: sidebarState.setEditingSessionName,
    loadingSessions: loadingSessions,
    setLoadingSessions: () => {}, // No-op since it's controlled externally
    additionalSessions: additionalSessions as UseSessionManagementArgs['additionalSessions'],
    setAdditionalSessions: () => {}, // No-op since it's controlled externally
    activeSessions: (activeSessions ?? {}) as Parameters<
      typeof useSessionManagement
    >[0]['activeSessions'],
    setActiveSessions: () => {}, // No-op since it's controlled externally
    t,
  });

  // Context menu
  const contextMenuHandlers = useContextMenu(
    sidebarState.contextMenu,
    sidebarState.setContextMenu,
    sidebarState.copyToast,
    sidebarState.setCopyToast,
    t as (key: string, fallback?: string) => string
  );

  // Delete confirmation handlers
  const deleteConfirmationHandlers = useDeleteConfirmation({
    deleteConfirmation: sidebarState.deleteConfirmation,
    setDeleteConfirmation: sidebarState.setDeleteConfirmation,
    sessionDeleteConfirmation: sidebarState.sessionDeleteConfirmation,
    setSessionDeleteConfirmation: sidebarState.setSessionDeleteConfirmation,
    deleteAllSessionsConfirmation: sidebarState.deleteAllSessionsConfirmation,
    setDeleteAllSessionsConfirmation: sidebarState.setDeleteAllSessionsConfirmation,
    deletingProjects: sidebarState.deletingProjects,
    setDeletingProjects: sidebarState.setDeletingProjects,
    onProjectDelete: onProjectDelete,
    onSessionDelete: async (sessionId: string) => {
      if (onSessionDelete) {
        onSessionDelete(sessionId);
      }
    },
    t,
  });

  // TaskMaster context
  const { setCurrentProject, mcpServerStatus } = useTaskMaster();
  const { tasksEnabled } = useTasksSettings();

  // Pin overrides for optimistic UI updates
  const [pinOverrides, setPinOverrides] = useState<Map<string, boolean>>(new Map());

  // Helper function wrapper - standardized to accept project name for child components
  const getAllSessionsForProject = useCallback(
    (project: ProjectViewModel): SessionListItem[] => {
      const sessions = getAllSessions(project, additionalSessions);
      if (pinOverrides.size === 0) return sessions;
      const mapped = sessions.map((s) => {
        const override = pinOverrides.get(s.id);
        if (override !== undefined) {
          return { ...s, isPinned: override };
        }
        return s;
      });
      return mapped.sort((a, b) => {
        const aPinned = a.isPinned ? 1 : 0;
        const bPinned = b.isPinned ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        return new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime();
      });
    },
    [additionalSessions, pinOverrides]
  );

  const handleContextMenuRename = (
    _project: ProjectViewModel,
    _startEditing: (p: ProjectViewModel) => void
  ) => {
    contextMenuHandlers.handleContextMenuRename(_project, projectManagement.startEditing);
  };

  const handleContextMenuDeleteAllSessions = (_project: ProjectViewModel) => {
    contextMenuHandlers.handleContextMenuDeleteAllSessions(
      _project,
      getAllSessionsForProject,
      sidebarState.setDeleteAllSessionsConfirmation
    );
  };

  const handleContextMenuDelete = (_project: ProjectViewModel) => {
    contextMenuHandlers.handleContextMenuDelete(
      _project,
      projectManagement.deleteProject,
      getAllSessionsForProject
    );
  };

  const handleStartEditing = (projectName: string) => {
    const project = projects?.find((p) => p.name === projectName);
    if (!project) return;
    projectManagement.startEditing(project);
  };

  const handleProjectContextMenu = (projectName: string, e: React.MouseEvent) => {
    const project = projects?.find((p) => p.name === projectName);
    if (!project) return;
    contextMenuHandlers.handleContextMenu(e, project);
  };

  // Combined sorting and filtering
  const sortedProjects = sortProjects(
    projects || [],
    sidebarState.projectSortOrder,
    isProjectStarred,
    additionalSessions
  );

  const filteredProjects = filterProjects(sortedProjects, sidebarState.searchFilter);

  // Provider filtering: filter projects by whether loaded sessions match
  const providerFilteredProjects =
    sidebarState.providerFilter === 'all'
      ? filteredProjects
      : filteredProjects.filter((project) => {
          const sessions = getAllSessions(project, additionalSessions);
          return sessions.some((s) => s.provider === sidebarState.providerFilter);
        });

  // Enhanced project selection that updates both the main UI and TaskMaster context
  const handleProjectSelect = (project: ProjectViewModel) => {
    onProjectSelect?.(project);
    setCurrentProject(project);
  };

  // Touch handler
  const handleTouchClick = createTouchHandler;

  // Pin/unpin session handler with optimistic update
  const handlePinSession = useCallback(
    async (sessionId: string, pinned: boolean) => {
      // Optimistic update
      setPinOverrides((prev) => new Map(prev).set(sessionId, pinned));

      try {
        const response = await authenticatedFetch(`/api/sessions/${sessionId}/pin`, {
          method: 'PATCH',
          body: JSON.stringify({ pinned }),
        });
        if (response.ok) {
          // Clear override so next data refresh uses server state
          setPinOverrides((prev) => {
            const next = new Map(prev);
            next.delete(sessionId);
            return next;
          });
          // Refresh to pick up server-side pin state
          onRefresh?.();
        } else {
          // Revert on failure
          setPinOverrides((prev) => {
            const next = new Map(prev);
            next.delete(sessionId);
            return next;
          });
        }
      } catch (error) {
        console.error('Failed to pin/unpin session:', error);
        // Revert on error
        setPinOverrides((prev) => {
          const next = new Map(prev);
          next.delete(sessionId);
          return next;
        });
      }
    },
    [setPinOverrides, onRefresh]
  );

  return (
    <>
      {/* All Sidebar Modals and Overlays */}
      <SidebarModals
        // Project Creation Wizard
        showNewProject={sidebarState.showNewProject}
        onCloseNewProject={() => sidebarState.setShowNewProject(false)}
        onProjectCreated={(_project) => {
          // Refresh projects list after creation
          if (window.refreshProjects) {
            window.refreshProjects();
          }
        }}
        // Delete Confirmation Modal
        deleteConfirmation={sidebarState.deleteConfirmation}
        onCancelDeleteProject={deleteConfirmationHandlers.cancelDeleteProject}
        onConfirmDeleteProject={deleteConfirmationHandlers.confirmDeleteProject}
        // Context Menu
        contextMenu={sidebarState.contextMenu}
        onContextMenuRename={handleContextMenuRename}
        onContextMenuCopyName={contextMenuHandlers.handleContextMenuCopyName}
        onContextMenuCopyPath={contextMenuHandlers.handleContextMenuCopyPath}
        onContextMenuDeleteAllSessions={handleContextMenuDeleteAllSessions}
        onContextMenuDelete={handleContextMenuDelete}
        getAllSessions={getAllSessionsForProject}
        // Copy Toast
        copyToast={sidebarState.copyToast}
        // Session Delete Modal
        sessionDeleteConfirmation={sidebarState.sessionDeleteConfirmation}
        onCancelDeleteSession={deleteConfirmationHandlers.cancelDeleteSession}
        onConfirmDeleteSession={() => sessionManagement.confirmDeleteSession(onSessionDelete)}
        // Delete All Sessions Modal
        deleteAllSessionsConfirmation={sidebarState.deleteAllSessionsConfirmation}
        onCancelDeleteAllSessions={deleteConfirmationHandlers.cancelDeleteAllSessions}
        onConfirmDeleteAllSessions={deleteConfirmationHandlers.confirmDeleteAllSessions}
      />

      <div
        data-testid="sidebar"
        className="h-full flex flex-col bg-card md:select-none"
        style={isPWA && isMobile ? { paddingTop: '44px' } : {}}
      >
        {/* Header */}
        <SidebarHeader
          isPWA={isPWA}
          isMobile={isMobile}
          onToggleSidebar={onToggleSidebar}
          onRefresh={onRefresh}
          setShowNewProject={sidebarState.setShowNewProject}
          isRefreshing={sidebarState.isRefreshing}
          setIsRefreshing={sidebarState.setIsRefreshing}
        />

        {/* Action Buttons - Desktop only - Always show when not loading */}
        <ActionButtons
          isLoading={isLoading}
          isMobile={isMobile}
          onRefresh={onRefresh}
          onExpandAll={() => {
            if (projects) {
              sidebarState.setExpandedProjects(new Set(projects.map((p) => p.name)));
            }
          }}
          onCollapseAll={() => {
            sidebarState.setExpandedProjects(new Set());
          }}
          setShowNewProject={sidebarState.setShowNewProject}
          isRefreshing={sidebarState.isRefreshing}
          setIsRefreshing={sidebarState.setIsRefreshing}
        />

        {/* Search Filter - Only show when there are projects */}
        {(projects?.length || 0) > 0 && !isLoading && (
          <SearchFilter
            searchFilter={sidebarState.searchFilter}
            onSearchChange={sidebarState.setSearchFilter}
            providerFilter={sidebarState.providerFilter}
            onProviderFilterChange={sidebarState.setProviderFilter}
          />
        )}

        {/* Projects List */}
        <ProjectsList
          isLoading={isLoading}
          loadingProgress={loadingProgress}
          projects={projects}
          filteredProjects={providerFilteredProjects}
          expandedProjects={Array.from(sidebarState.expandedProjects)}
          selectedProject={selectedProject}
          starredProjects={Array.from(starredProjects)}
          deletingProjects={Array.from(sidebarState.deletingProjects)}
          editingProject={sidebarState.editingProject}
          editingName={sidebarState.editingName}
          editingSession={sidebarState.editingSession}
          editingSessionName={sidebarState.editingSessionName}
          activeSessions={activeSessions || {}}
          selectedSession={selectedSession}
          tasksEnabled={tasksEnabled}
          mcpServerStatus={(mcpServerStatus || {}) as Record<string, boolean>}
          currentTime={currentTime}
          getAllSessions={getAllSessionsForProject}
          onToggleProject={projectManagement.toggleProject}
          onProjectSelect={handleProjectSelect}
          onSessionClick={(session: SessionListItem, projectName: string) => {
            // Optimistically remove completed/failed status before the API call
            const sessionId = session.session_id || session.id;
            const status = activeSessions?.[sessionId];
            if (status && (status.status === 'completed' || status.status === 'failed')) {
              onAcknowledgeSession?.(sessionId);
            }
            sessionManagement.handleSessionClick(
              session,
              projectName,
              onSessionSelect || (() => {})
            );
          }}
          onEditingNameChange={sidebarState.setEditingName}
          onSaveProjectName={projectManagement.saveProjectName}
          onCancelEditing={projectManagement.cancelEditing}
          onToggleStarProject={toggleStarProject}
          onDeleteProject={(_projectName: string) => {
            const project = projects?.find((p) => p.name === _projectName);
            if (project) projectManagement.deleteProject(project, getAllSessionsForProject);
          }}
          onStartEditing={handleStartEditing}
          onContextMenu={handleProjectContextMenu}
          handleTouchClick={handleTouchClick}
          onNewSession={onNewSession || (() => {})}
          onPinSession={handlePinSession}
          loadingSessions={loadingSessions}
          showDeleteSessionConfirmation={sessionManagement.showDeleteSessionConfirmation}
          initialSessionsLoaded={initialSessionsLoaded || {}}
          loadMoreSessions={(projectName: string) => {
            const project = projects?.find((p) => p.name === projectName);
            if (project) loadMoreSessions(project);
          }}
          onUpdateSessionSummary={sessionManagement.updateSessionSummary}
          onStartEditingSession={(session) => {
            sidebarState.setEditingSession(session.id);
            sidebarState.setEditingSessionName(session.summary || t('projects.newSession'));
          }}
          onEditingSessionNameChange={sidebarState.setEditingSessionName}
          onCancelEditingSession={() => {
            sidebarState.setEditingSession(null);
            sidebarState.setEditingSessionName('');
          }}
          isMobile={isMobile}
          isProjectStarred={isProjectStarred}
          providerFilter={sidebarState.providerFilter}
        />

        {/* Settings Section */}
        <SidebarSettings
          onShowSettings={onShowSettings}
          activeSessions={activeSessions}
          projects={projects}
        />
      </div>
    </>
  );
};

export default Sidebar;
