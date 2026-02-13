import React from 'react';
import { useTranslation } from 'react-i18next';

interface SidebarProps {
  currentVersion?: string;
  isLoading?: boolean;
  isMobile?: boolean;
  isPWA?: boolean;
  latestVersion?: string;
  loadingProgress?: LoadingProgress;
  onNewSession?: (projectName: string) => void;
  onProjectDelete?: (project: Project) => void;
  onProjectSelect?: (project: Project) => void;
  onRefresh?: () => void;
  onSessionDelete?: (sessionId: string) => void;
  onSessionSelect?: (session: Session) => void;
  onShowSettings?: () => void;
  onShowVersionModal?: () => void;
  onToggleSidebar?: () => void;
  projects?: Project[];
  releaseInfo?: any;
  selectedProject?: Project | null;
  selectedSession?: Session | null;
  updateAvailable?: boolean;
  activeSessions?: Record<string, any>;
  additionalSessions: Record<string, Session[]>;
  loadingSessions: Record<string, boolean>;
  initialSessionsLoaded: Record<string, boolean>;
  currentTime: Date;
  loadMoreSessions: (project: Project) => Promise<void>;
}

import { useSessionManagement } from '../features/chat/hooks/useSessionManagement';
import { useTaskMaster } from '../features/taskmaster/contexts/TaskMasterContext';
import { useTasksSettings } from '../features/taskmaster/contexts/TasksSettingsContext';

// Sidebar components
import { useDeleteConfirmation } from '../hooks/useDeleteConfirmation';
import { useContextMenu } from '../hooks/useMenuOperations';
import { useStarredProjects, useProjectManagement } from '../hooks/useProjects';
import { useSidebarState } from '../hooks/useSidebar';
import {
  getAllSessions,
  sortProjects,
  filterProjects,
  createTouchHandler,
} from '../utils/sidebarUtils';

import ActionButtons from './sidebar/ActionButtons';
import ProjectsList from './sidebar/ProjectsList';
import SearchFilter from './sidebar/SearchFilter';
import SidebarHeader from './sidebar/SidebarHeader';
import SidebarModals from './sidebar/SidebarModals';
import SidebarSettings from './sidebar/SidebarSettings';
import VersionUpdateNotification from './sidebar/VersionUpdateNotification';

// Custom hooks

// Utility functions

import type { Project, Session, LoadingProgress } from '../types/components';
import type { ProjectViewModel, Session as DomainSession } from '@shared/models';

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
  updateAvailable,
  latestVersion,
  currentVersion: _currentVersion,
  releaseInfo,
  onShowVersionModal,
  isPWA,
  isMobile,
  onToggleSidebar,
  activeSessions,
  additionalSessions,
  loadingSessions,
  initialSessionsLoaded,
  currentTime,
  loadMoreSessions,
}) => {
  const { t } = useTranslation('sidebar');

  // Custom hooks
  const sidebarState = useSidebarState();
  const { starredProjects, isProjectStarred, toggleStarProject } = useStarredProjects();

  // Project management - cast types to shared models for compatibility
  const projectManagement = useProjectManagement({
    projects: (projects || []) as ProjectViewModel[],
    selectedProject: selectedProject as ProjectViewModel | null,
    selectedSession: selectedSession as DomainSession | null,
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
    additionalSessions: additionalSessions as Record<string, DomainSession[]>,
    setAdditionalSessions: () => {}, // No-op since it's controlled externally
    activeSessions: activeSessions || {},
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
    onProjectDelete: onProjectDelete as any, // Cast to avoid contravariance issues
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

  // Helper function wrapper - standardized to accept project name for child components
  const getAllSessionsForProject = (projectName: string) => {
    const project = projects?.find((p) => p.name === projectName);
    if (!project) return [];
    return getAllSessions(project, additionalSessions);
  };

  // Combined sorting and filtering
  const sortedProjects = sortProjects(
    projects || [],
    sidebarState.projectSortOrder,
    isProjectStarred,
    additionalSessions
  );

  const filteredProjects = filterProjects(sortedProjects, sidebarState.searchFilter);

  // Enhanced project selection that updates both the main UI and TaskMaster context
  const handleProjectSelect = (project: Project) => {
    onProjectSelect?.(project);
    setCurrentProject(project);
  };

  // Touch handler
  const handleTouchClick = createTouchHandler;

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
        onContextMenuRename={contextMenuHandlers.handleContextMenuRename as any}
        onContextMenuCopyName={contextMenuHandlers.handleContextMenuCopyName as any}
        onContextMenuCopyPath={contextMenuHandlers.handleContextMenuCopyPath as any}
        onContextMenuDeleteAllSessions={
          contextMenuHandlers.handleContextMenuDeleteAllSessions as any
        }
        onContextMenuDelete={contextMenuHandlers.handleContextMenuDelete as any}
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
          setShowNewProject={sidebarState.setShowNewProject}
          isRefreshing={sidebarState.isRefreshing}
          setIsRefreshing={sidebarState.setIsRefreshing}
        />

        {/* Search Filter - Only show when there are projects */}
        {(projects?.length || 0) > 0 && !isLoading && (
          <SearchFilter
            searchFilter={sidebarState.searchFilter}
            onSearchChange={sidebarState.setSearchFilter}
          />
        )}

        {/* Projects List */}
        <ProjectsList
          isLoading={isLoading}
          loadingProgress={loadingProgress as any}
          projects={projects}
          filteredProjects={filteredProjects as any}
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
          currentTime={currentTime || Date.now()}
          getAllSessions={getAllSessionsForProject as (projectName: string) => Session[]}
          onToggleProject={projectManagement.toggleProject}
          onProjectSelect={handleProjectSelect}
          onSessionClick={(session: Session, projectName: string) =>
            sessionManagement.handleSessionClick(
              session as DomainSession,
              projectName,
              onSessionSelect || (() => {})
            )
          }
          onEditingNameChange={sidebarState.setEditingName}
          onSaveProjectName={projectManagement.saveProjectName}
          onCancelEditing={projectManagement.cancelEditing}
          onToggleStarProject={toggleStarProject}
          onDeleteProject={(_projectName: string) => {
            const project = projects?.find((p) => p.name === _projectName);
            if (project)
              projectManagement.deleteProject(
                project as ProjectViewModel,
                getAllSessionsForProject as any
              );
          }}
          onStartEditing={projectManagement.startEditing as any}
          onContextMenu={contextMenuHandlers.handleContextMenu as any}
          handleTouchClick={handleTouchClick}
          onNewSession={onNewSession || (() => {})}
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
          t={t}
        />

        {/* Version Update Notification */}
        <VersionUpdateNotification
          updateAvailable={updateAvailable}
          onShowVersionModal={onShowVersionModal}
          releaseInfo={releaseInfo}
          latestVersion={latestVersion}
        />

        {/* Settings Section */}
        <SidebarSettings onShowSettings={onShowSettings} />
      </div>
    </>
  );
};

export default Sidebar;
