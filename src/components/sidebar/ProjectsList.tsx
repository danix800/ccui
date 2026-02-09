import React from 'react';
import { ScrollArea } from '../ui/scroll-area';
import ProjectItem from '../sidebar/ProjectItem';
import LoadingState from '../sidebar/LoadingState';
import EmptyStates from '../sidebar/EmptyStates';
import type { Project, Session } from '../types/domain';

interface ProjectsListProps {
  activeSessions?: any[];
  currentTime?: any;
  deletingProjects?: any[];
  editingName?: any;
  editingProject?: any;
  editingSession?: any;
  editingSessionName?: any;
  expandedProjects?: any[];
  filteredProjects?: any[];
  getAllSessions?: any[];
  handleTouchClick?: any;
  initialSessionsLoaded?: any;
  isLoading?: boolean;
  isMobile?: boolean;
  isProjectStarred?: boolean;
  loadMoreSessions?: any[];
  loadingProgress?: any[];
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
  projects?: Project[];
  selectedProject?: any;
  selectedSession?: any;
  showDeleteSessionConfirmation?: boolean;
  starredProjects?: any[];
  t?: any;
  tasksEnabled?: any;
}

const ProjectsList: React.FC<ProjectsListProps> = ({ 
  isLoading,
  loadingProgress,
  projects,
  filteredProjects,
  expandedProjects,
  selectedProject,
  starredProjects,
  deletingProjects,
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
  isMobile,
  isProjectStarred,
  t
 }: ProjectsListProps)  => {
  return (
    <ScrollArea data-testid="projects-list" className="flex-1 md:px-2 md:py-3 overflow-y-auto overscroll-contain">
      <div className="md:space-y-1 pb-safe-area-inset-bottom">
        {isLoading ? (
          <LoadingState loadingProgress={loadingProgress} />
        ) : projects.length === 0 ? (
          <EmptyStates type="no-projects" />
        ) : filteredProjects.length === 0 ? (
          <EmptyStates type="no-matching" />
        ) : (
          filteredProjects.map((project) => {
            const isExpanded = expandedProjects.has(project.name);
            // Project is "selected" if:
            // 1. The current session belongs to it, OR
            // 2. No session is selected but this project is selected (new session mode)
            const isSelected = selectedSession?.__projectName === project.name
              || (!selectedSession && selectedProject?.name === project.name);
            const isStarred = isProjectStarred(project.name);
            const isDeleting = deletingProjects.has(project.name);

            return (
              <ProjectItem
                key={project.name}
                project={project}
                isExpanded={isExpanded}
                isSelected={isSelected}
                isStarred={isStarred}
                isDeleting={isDeleting}
                editingProject={editingProject}
                editingName={editingName}
                editingSession={editingSession}
                editingSessionName={editingSessionName}
                activeSessions={activeSessions}
                selectedSession={selectedSession}
                tasksEnabled={tasksEnabled}
                mcpServerStatus={mcpServerStatus}
                currentTime={currentTime}
                getAllSessions={getAllSessions}
                onToggleProject={onToggleProject}
                onProjectSelect={onProjectSelect}
                onSessionClick={onSessionClick}
                onEditingNameChange={onEditingNameChange}
                onSaveProjectName={onSaveProjectName}
                onCancelEditing={onCancelEditing}
                onToggleStarProject={onToggleStarProject}
                onDeleteProject={onDeleteProject}
                onStartEditing={onStartEditing}
                onContextMenu={onContextMenu}
                handleTouchClick={handleTouchClick}
                onNewSession={onNewSession}
                loadingSessions={loadingSessions}
                showDeleteSessionConfirmation={showDeleteSessionConfirmation}
                initialSessionsLoaded={initialSessionsLoaded}
                loadMoreSessions={loadMoreSessions}
                onEditingSessionNameChange={onEditingSessionNameChange}
                onUpdateSessionSummary={onUpdateSessionSummary}
                onStartEditingSession={onStartEditingSession}
                onCancelEditingSession={onCancelEditingSession}
                selectedProject={selectedProject}
                isMobile={isMobile}
              />
            );
          })
        )}
      </div>
    </ScrollArea>
  );
};

export default ProjectsList;