import React from 'react';
import { cn } from '../../lib/utils';
import { useTranslation } from 'react-i18next';
import { useSessionData } from './hooks/useSessionData';
import { useProjectDisplay, formatTimeAgo } from './hooks/useProjectDisplay';
import MobileProjectHeader from './components/MobileProjectHeader';
import DesktopProjectHeader from './components/DesktopProjectHeader';
import SessionsList from './components/SessionsList';

function ProjectItem({
  project,
  isExpanded,
  isSelected,
  isStarred,
  isDeleting,
  editingProject,
  editingName,
  editingSession,
  editingSessionName,
  activeSessions,
  selectedSession,
  tasksEnabled,
  mcpServerStatus,
  currentTime,
  getAllSessions,
  onToggleProject,
  onProjectSelect,
  onSessionClick,
  onEditingNameChange,
  onSaveProjectName,
  onCancelEditing,
  onToggleStarProject,
  onDeleteProject,
  onStartEditing,
  onContextMenu,
  handleTouchClick,
  onNewSession,
  loadingSessions,
  showDeleteSessionConfirmation,
  initialSessionsLoaded,
  loadMoreSessions,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
  selectedProject,
  isMobile
}) {
  const { t } = useTranslation('sidebar');
  const { isAIMaster, displayName } = useProjectDisplay(project);
  const { projectStatus, processSessionData } = useSessionData(project, getAllSessions, activeSessions, currentTime);

  return (
    <div data-testid="project-item" key={project.name} className={cn("md:space-y-1", isDeleting && "opacity-50 pointer-events-none")}>
      {/* Project Header */}
      <div className="group md:group">
        {/* Mobile Project Item */}
        <MobileProjectHeader
          project={project}
          isExpanded={isExpanded}
          isSelected={isSelected}
          isStarred={isStarred}
          isAIMaster={isAIMaster}
          displayName={displayName}
          editingProject={editingProject}
          editingName={editingName}
          projectStatus={projectStatus}
          tasksEnabled={tasksEnabled}
          mcpServerStatus={mcpServerStatus}
          getAllSessions={getAllSessions}
          onToggleProject={onToggleProject}
          onEditingNameChange={onEditingNameChange}
          onSaveProjectName={onSaveProjectName}
          onCancelEditing={onCancelEditing}
          onToggleStarProject={onToggleStarProject}
          onDeleteProject={onDeleteProject}
          onStartEditing={onStartEditing}
          handleTouchClick={handleTouchClick}
          t={t}
        />

        {/* Desktop Project Item */}
        <DesktopProjectHeader
          project={project}
          isExpanded={isExpanded}
          isSelected={isSelected}
          isStarred={isStarred}
          isAIMaster={isAIMaster}
          displayName={displayName}
          editingProject={editingProject}
          editingName={editingName}
          projectStatus={projectStatus}
          selectedProject={selectedProject}
          onProjectSelect={onProjectSelect}
          onToggleProject={onToggleProject}
          onContextMenu={onContextMenu}
          onEditingNameChange={onEditingNameChange}
          onSaveProjectName={onSaveProjectName}
          onCancelEditing={onCancelEditing}
          onToggleStarProject={onToggleStarProject}
          handleTouchClick={handleTouchClick}
          t={t}
        />
      </div>

      {/* Sessions List */}
      {isExpanded && (
        <SessionsList
          project={project}
          initialSessionsLoaded={initialSessionsLoaded}
          loadingSessions={loadingSessions}
          getAllSessions={getAllSessions}
          selectedSession={selectedSession}
          activeSessions={activeSessions}
          currentTime={currentTime}
          editingSession={editingSession}
          editingSessionName={editingSessionName}
          onSessionClick={onSessionClick}
          onDeleteSession={showDeleteSessionConfirmation}
          onEditingSessionNameChange={onEditingSessionNameChange}
          onUpdateSessionSummary={onUpdateSessionSummary}
          onStartEditingSession={onStartEditingSession}
          onCancelEditingSession={onCancelEditingSession}
          onProjectSelect={onProjectSelect}
          handleTouchClick={handleTouchClick}
          loadMoreSessions={loadMoreSessions}
          onNewSession={onNewSession}
          processSessionData={processSessionData}
          formatTimeAgo={formatTimeAgo}
          t={t}
        />
      )}
    </div>
  );
}

export default ProjectItem;