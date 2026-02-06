import React from 'react';
import { ScrollArea } from '../ui/scroll-area';
import ProjectItem from '../sidebar/ProjectItem';
import LoadingState from '../sidebar/LoadingState';
import EmptyStates from '../sidebar/EmptyStates';

const ProjectsList = ({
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
}) => {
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
            const isSelected = selectedProject?.name === project.name;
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