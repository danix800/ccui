import React from 'react';
import { cn } from '../../lib/utils';
import { useTranslation } from 'react-i18next';
import { useSessionData } from './hooks/useSessionData';
import { useProjectDisplay, formatTimeAgo } from './hooks/useProjectDisplay';
import MobileProjectHeader from './components/MobileProjectHeader';
import DesktopProjectHeader from './components/DesktopProjectHeader';
import SessionsList from './components/SessionsList';
import type { Project, Session } from '../types/domain';

interface ProjectItemProps {
  activeSessions?: any[];
  currentTime?: any;
  editingName?: any;
  editingProject?: any;
  editingSession?: any;
  editingSessionName?: any;
  getAllSessions?: any[];
  handleTouchClick?: any;
  initialSessionsLoaded?: any;
  isDeleting?: boolean;
  isExpanded?: boolean;
  isMobile?: boolean;
  isSelected?: boolean;
  isStarred?: boolean;
  loadMoreSessions?: any[];
  loadingSessions?: any[];
  mcpServerStatus?: any[];
  onCancelEditing?: () => void;
  onCancelEditingSession?: () => void;
  onContextMenu?: () => void;
  onDeleteProject?: () => void;
  onEditingNameChange?: () => void;
  onEditingSessionNameChange?: () => void;
  onNewSession?: () => void;
  onProjectSelect?: () => void;
  onSaveProjectName?: () => void;
  onSessionClick?: () => void;
  onStartEditing?: () => void;
  onStartEditingSession?: () => void;
  onToggleProject?: () => void;
  onToggleStarProject?: () => void;
  onUpdateSessionSummary?: () => void;
  project?: Project;
  selectedProject?: any;
  selectedSession?: any;
  showDeleteSessionConfirmation?: boolean;
  tasksEnabled?: any;
}

const ProjectItem: React.FC<ProjectItemProps> = ({ 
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
 }) => {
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
          getAllSessions={getAllSessions}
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