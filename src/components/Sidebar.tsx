import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Project, Session, Task } from '../types/domain';

interface SidebarProps {
  currentVersion?: any;
  isLoading?: boolean;
  isMobile?: boolean;
  isPWA?: boolean;
  latestVersion?: any;
  loadingProgress?: any[];
  onNewSession?: () => void;
  onProjectDelete?: () => void;
  onProjectSelect?: () => void;
  onRefresh?: () => void;
  onSessionDelete?: () => void;
  onSessionSelect?: () => void;
  onShowSettings?: () => void;
  onShowVersionModal?: () => void;
  onToggleSidebar?: () => void;
  projects?: Project[];
  releaseInfo?: any;
  selectedProject?: any;
  selectedSession?: any;
  updateAvailable?: any;
}

import { useTaskMaster } from '../features/taskmaster/contexts/TaskMasterContext';
import { useTasksSettings } from '../features/taskmaster/contexts/TasksSettingsContext';

// Sidebar components
import SearchFilter from './sidebar/SearchFilter';
import VersionUpdateNotification from './sidebar/VersionUpdateNotification';
import SidebarHeader from './sidebar/SidebarHeader';
import SidebarSettings from './sidebar/SidebarSettings';
import ActionButtons from './sidebar/ActionButtons';
import ProjectsList from './sidebar/ProjectsList';
import SidebarModals from './sidebar/SidebarModals';

// Custom hooks
import { useSidebarState } from '../hooks/useSidebar';
import { useActiveSessionsTracking } from '../features/chat/hooks/useSessions';
import { useStarredProjects, useProjectManagement } from '../hooks/useProjects';
import { useSessionManagement } from '../features/chat/hooks/useSessionManagement';
import { useContextMenu } from '../hooks/useMenuOperations';
import { useDeleteConfirmation } from '../hooks/useDeleteConfirmation';

// Utility functions
import {
  getAllSessions,
  sortProjects,
  filterProjects,
  createTouchHandler
} from '../utils/sidebarUtils';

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
  currentVersion,
  releaseInfo,
  onShowVersionModal,
  isPWA,
  isMobile,
  onToggleSidebar
 }) => {
  const { t } = useTranslation('sidebar');

  // Custom hooks
  const sidebarState = useSidebarState(projects);
  const { isProjectStarred, toggleStarProject } = useStarredProjects();

  // Use active sessions tracking
  useActiveSessionsTracking(sidebarState.setActiveSessions);

  // Project management
  const projectManagement = useProjectManagement({
    selectedProject,
    selectedSession,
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
    t
  });

  // Session management
  const sessionManagement = useSessionManagement({
    sessionDeleteConfirmation: sidebarState.sessionDeleteConfirmation,
    setSessionDeleteConfirmation: sidebarState.setSessionDeleteConfirmation,
    editingSession: sidebarState.editingSession,
    setEditingSession: sidebarState.setEditingSession,
    editingSessionName: sidebarState.editingSessionName,
    setEditingSessionName: sidebarState.setEditingSessionName,
    loadingSessions: sidebarState.loadingSessions,
    setLoadingSessions: sidebarState.setLoadingSessions,
    additionalSessions: sidebarState.additionalSessions,
    setAdditionalSessions: sidebarState.setAdditionalSessions,
    activeSessions: sidebarState.activeSessions,
    setActiveSessions: sidebarState.setActiveSessions,
    t
  });

  // Context menu
  const contextMenuHandlers = useContextMenu(
    sidebarState.contextMenu,
    sidebarState.setContextMenu,
    sidebarState.copyToast,
    sidebarState.setCopyToast,
    t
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
    onProjectDelete,
    onSessionDelete,
    t
  });

  // TaskMaster context
  const { setCurrentProject, mcpServerStatus } = useTaskMaster();
  const { tasksEnabled } = useTasksSettings();

  // Helper function wrapper
  const getAllSessionsForProject = (project) => {
    return getAllSessions(project, sidebarState.additionalSessions);
  };

  // Combined sorting and filtering
  const sortedProjects = sortProjects(
    projects,
    sidebarState.projectSortOrder,
    isProjectStarred,
    sidebarState.additionalSessions
  );

  const filteredProjects = filterProjects(sortedProjects, sidebarState.searchFilter);

  // Enhanced project selection that updates both the main UI and TaskMaster context
  const handleProjectSelect = (project) => {
    onProjectSelect(project);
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
        onProjectCreated={(project) => {
          // Refresh projects list after creation
          if (window.refreshProjects) {
            window.refreshProjects();
          } else {
            window.location.reload();
          }
        }}

        // Delete Confirmation Modal
        deleteConfirmation={sidebarState.deleteConfirmation}
        onCancelDeleteProject={deleteConfirmationHandlers.cancelDeleteProject}
        onConfirmDeleteProject={deleteConfirmationHandlers.confirmDeleteProject}

        // Context Menu
        contextMenu={sidebarState.contextMenu}
        onContextMenuRename={(project) => contextMenuHandlers.handleContextMenuRename(project, projectManagement.startEditing)}
        onContextMenuCopyName={contextMenuHandlers.handleContextMenuCopyName}
        onContextMenuCopyPath={contextMenuHandlers.handleContextMenuCopyPath}
        onContextMenuDeleteAllSessions={(project) => contextMenuHandlers.handleContextMenuDeleteAllSessions(
          project,
          getAllSessionsForProject,
          sidebarState.setDeleteAllSessionsConfirmation
        )}
        onContextMenuDelete={(project) => contextMenuHandlers.handleContextMenuDelete(
          project,
          projectManagement.deleteProject,
          getAllSessionsForProject
        )}
        getAllSessions={getAllSessionsForProject}

        // Copy Toast
        copyToast={sidebarState.copyToast}

        // Session Delete Modal
        sessionDeleteConfirmation={sidebarState.sessionDeleteConfirmation}
        onCancelDeleteSession={deleteConfirmationHandlers.cancelDeleteSession}
        onConfirmDeleteSession={deleteConfirmationHandlers.confirmDeleteSession}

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
        {projects.length > 0 && !isLoading && (
          <SearchFilter
            searchFilter={sidebarState.searchFilter}
            onSearchChange={sidebarState.setSearchFilter}
          />
        )}

        {/* Projects List */}
        <ProjectsList
          isLoading={isLoading}
          loadingProgress={loadingProgress}
          projects={projects}
          filteredProjects={filteredProjects}
          expandedProjects={sidebarState.expandedProjects}
          selectedProject={selectedProject}
          starredProjects={sidebarState.starredProjects}
          deletingProjects={sidebarState.deletingProjects}
          editingProject={sidebarState.editingProject}
          editingName={sidebarState.editingName}
          editingSession={sidebarState.editingSession}
          editingSessionName={sidebarState.editingSessionName}
          activeSessions={sidebarState.activeSessions}
          selectedSession={selectedSession}
          tasksEnabled={tasksEnabled}
          mcpServerStatus={mcpServerStatus}
          currentTime={sidebarState.currentTime}
          getAllSessions={getAllSessionsForProject}
          onToggleProject={projectManagement.toggleProject}
          onProjectSelect={handleProjectSelect}
          onSessionClick={(session, projectName) => sessionManagement.handleSessionClick(session, projectName, onSessionSelect)}
          onEditingNameChange={sidebarState.setEditingName}
          onSaveProjectName={projectManagement.saveProjectName}
          onCancelEditing={projectManagement.cancelEditing}
          onToggleStarProject={toggleStarProject}
          onDeleteProject={projectManagement.deleteProject}
          onStartEditing={projectManagement.startEditing}
          onContextMenu={contextMenuHandlers.handleContextMenu}
          handleTouchClick={handleTouchClick}
          onNewSession={onNewSession}
          loadingSessions={sidebarState.loadingSessions}
          showDeleteSessionConfirmation={sessionManagement.showDeleteSessionConfirmation}
          initialSessionsLoaded={sidebarState.initialSessionsLoaded}
          loadMoreSessions={sessionManagement.loadMoreSessions}
          onEditingSessionNameChange={sidebarState.setEditingSessionName}
          onUpdateSessionSummary={sessionManagement.updateSessionSummary}
          onStartEditingSession={(session) => {
            sidebarState.setEditingSession(session.id);
            sidebarState.setEditingSessionName(session.summary || t('projects.newSession'));
          }}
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
}

export default Sidebar;
