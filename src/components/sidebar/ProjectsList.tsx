import React, { useMemo } from 'react';

import EmptyStates from '@/components/sidebar/EmptyStates';
import LoadingState from '@/components/sidebar/LoadingState';
import ProjectItem from '@/components/sidebar/ProjectItem';
import { ScrollArea } from '@/components/ui/scroll-area';

import type { ProviderFilter } from '@/hooks/useSidebar';
import type { LoadingProgress } from '@/types/loading-progress';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface ActiveSessionStatus {
  status: string;
  projectPath?: string;
  lastActivity?: string;
  lastUserInput?: string | null;
}

interface ProjectsListProps {
  activeSessions?: Record<string, ActiveSessionStatus> | string[];
  currentTime: Date;
  deletingProjects?: string[];
  editingName?: string | null;
  editingProject?: string | null;
  editingSession?: string | null;
  editingSessionName?: string;
  expandedProjects?: string[];
  filteredProjects?: ProjectViewModel[];
  getAllSessions: (project: ProjectViewModel) => SessionListItem[];
  handleTouchClick?: (handler: () => void) => (e: React.TouchEvent) => void;
  initialSessionsLoaded?: Record<string, boolean>;
  isLoading?: boolean;
  isMobile?: boolean;
  isPinned: (sessionId: string) => boolean;
  isProjectStarred?: (projectId: string) => boolean;
  providerFilter?: ProviderFilter;
  loadMoreSessions: (projectName: string) => void;
  loadingProgress?: LoadingProgress;
  loadingSessions?: Record<string, boolean>;
  mcpServerStatus?: Record<string, boolean>;
  onCancelEditing: () => void;
  onCancelEditingSession: () => void;
  onContextMenu: (projectName: string, e: React.MouseEvent) => void;
  onDeleteProject: (projectName: string) => void;
  onEditingNameChange: (name: string) => void;
  onEditingSessionNameChange: (name: string) => void;
  onNewSession: (projectName: string) => void;
  onProjectSelect: (project: ProjectViewModel) => void;
  onSaveProjectName: (projectName: string, newName: string) => void;
  onSessionClick: (session: SessionListItem, projectName: string) => void;
  onStartEditing: (projectName: string) => void;
  onStartEditingSession: (session: SessionListItem) => void;
  onTogglePin: (sessionId: string) => void;
  onToggleProject: (projectName: string) => void;
  onToggleStarProject?: (projectName: string) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, newSummary: string) => void;
  pinnedMap: Record<string, number>;
  projects?: ProjectViewModel[];
  selectedProject?: ProjectViewModel | null;
  selectedSession?: SessionListItem | null;
  showDeleteSessionConfirmation: (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider: string
  ) => void;
  starredProjects?: string[];
  // t: any;
  tasksEnabled: boolean;
}

const ProjectsList: React.FC<ProjectsListProps> = ({
  isLoading,
  loadingProgress,
  projects = [],
  filteredProjects = [],
  expandedProjects = [],
  selectedProject,
  starredProjects: _starredProjects = [],
  deletingProjects = [],
  editingProject,
  editingName,
  editingSession,
  editingSessionName,
  activeSessions = {},
  selectedSession,
  tasksEnabled,
  mcpServerStatus = {},
  currentTime,
  getAllSessions,
  isPinned,
  onToggleProject,
  onProjectSelect,
  onSessionClick,
  onEditingNameChange,
  onSaveProjectName,
  onCancelEditing,
  onToggleStarProject,
  onTogglePin,
  onDeleteProject,
  onStartEditing,
  onContextMenu,
  handleTouchClick,
  onNewSession,
  loadingSessions = {},
  pinnedMap,
  showDeleteSessionConfirmation,
  initialSessionsLoaded = {},
  loadMoreSessions,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
  isMobile,
  isProjectStarred,
  providerFilter = 'all',
}) => {
  // Wrap getAllSessions to filter by provider when active
  const getFilteredSessions = useMemo(() => {
    if (providerFilter === 'all') return getAllSessions;
    return (project: ProjectViewModel) =>
      getAllSessions(project).filter((s) => s.provider === providerFilter);
  }, [getAllSessions, providerFilter]);

  return (
    <ScrollArea data-testid="projects-list" className="flex-1 overflow-y-auto overscroll-contain">
      <div className="md:space-y-1 pb-safe-area-inset-bottom">
        {isLoading ? (
          <LoadingState loadingProgress={loadingProgress} />
        ) : projects.length === 0 ? (
          <EmptyStates type="no-projects" />
        ) : filteredProjects.length === 0 ? (
          <EmptyStates type="no-matching" />
        ) : (
          filteredProjects.map((project: ProjectViewModel) => {
            const isExpanded =
              expandedProjects instanceof Set
                ? expandedProjects.has(project.name)
                : Array.isArray(expandedProjects) && expandedProjects.includes(project.name);
            // ProjectViewModel is "selected" if:
            // 1. The current session belongs to it, OR
            // 2. No session is selected but this project is selected (new session mode)
            const isSelected =
              selectedSession?.projectName === project.name ||
              (!selectedSession && selectedProject?.name === project.name);
            const isStarred = isProjectStarred ? isProjectStarred(project.name) : false;
            const isDeleting =
              deletingProjects instanceof Set
                ? deletingProjects.has(project.name)
                : Array.isArray(deletingProjects) && deletingProjects.includes(project.name);

            return (
              <ProjectItem
                key={project.name}
                project={project}
                isExpanded={!!isExpanded}
                isSelected={isSelected}
                isSessionFiltered={
                  providerFilter !== 'all' &&
                  getAllSessions(project).length >= (project.sessionMeta?.totalCount ?? 0)
                }
                isStarred={isStarred}
                isDeleting={!!isDeleting}
                editingProject={editingProject}
                editingName={editingName}
                editingSession={editingSession}
                editingSessionName={editingSessionName}
                activeSessions={activeSessions}
                selectedSession={selectedSession}
                tasksEnabled={tasksEnabled}
                mcpServerStatus={mcpServerStatus}
                currentTime={currentTime}
                getAllSessions={getFilteredSessions}
                isPinned={isPinned}
                onToggleProject={onToggleProject}
                onProjectSelect={onProjectSelect}
                onSessionClick={onSessionClick}
                onEditingNameChange={onEditingNameChange}
                onSaveProjectName={onSaveProjectName}
                onCancelEditing={onCancelEditing}
                onToggleStarProject={onToggleStarProject}
                onTogglePin={onTogglePin}
                onDeleteProject={onDeleteProject}
                onStartEditing={onStartEditing}
                onContextMenu={onContextMenu}
                handleTouchClick={handleTouchClick}
                onNewSession={onNewSession}
                loadingSessions={loadingSessions || {}}
                pinnedMap={pinnedMap}
                showDeleteSessionConfirmation={showDeleteSessionConfirmation}
                initialSessionsLoaded={initialSessionsLoaded || {}}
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
