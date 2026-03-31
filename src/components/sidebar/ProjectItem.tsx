import React from 'react';
import { useTranslation } from 'react-i18next';

import DesktopProjectHeader from '@/components/sidebar/components/DesktopProjectHeader';
import MobileProjectHeader from '@/components/sidebar/components/MobileProjectHeader';
import SessionsList from '@/components/sidebar/components/SessionsList';
import { useProjectDisplay, formatTimeAgo } from '@/components/sidebar/hooks/useProjectDisplay';
import { useSessionData } from '@/components/sidebar/hooks/useSessionData';
import { cn } from '@/utils/twUtils';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface ActiveSessionStatus {
  status: string;
  projectPath?: string;
  lastActivity?: string;
  lastUserInput?: string | null;
}

interface ProjectItemProps {
  activeSessions?: Record<string, ActiveSessionStatus> | string[];
  currentTime: Date;
  editingName?: string | null;
  editingProject?: string | null;
  editingSession?: string | null;
  editingSessionName?: string;
  getAllSessions: (project: ProjectViewModel) => SessionListItem[];
  handleTouchClick?: (handler: () => void) => (e: React.TouchEvent) => void;
  initialSessionsLoaded?: Record<string, boolean>;
  isDeleting?: boolean;
  isExpanded?: boolean;
  isMobile?: boolean;
  isPinned: (sessionId: string) => boolean;
  isSelected?: boolean;
  isSessionFiltered?: boolean;
  isStarred?: boolean;
  loadMoreSessions: (projectName: string) => void;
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
  onUpdateSessionSummary: (projectName: string, sessionId: string, name: string) => void;
  pinnedMap: Record<string, number>;
  project: ProjectViewModel;
  selectedProject?: ProjectViewModel | null;
  selectedSession?: SessionListItem | null;
  showDeleteSessionConfirmation: (
    projectName: string,
    sessionId: string,
    sessionName: string,
    provider: string
  ) => void;
  tasksEnabled?: boolean;
}

const ProjectItem: React.FC<ProjectItemProps> = ({
  project,
  isExpanded,
  isSelected,
  isStarred,
  isSessionFiltered,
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
  loadingSessions,
  pinnedMap,
  showDeleteSessionConfirmation,
  initialSessionsLoaded,
  loadMoreSessions,
  onEditingSessionNameChange,
  onUpdateSessionSummary,
  onStartEditingSession,
  onCancelEditingSession,
  selectedProject,
  isMobile: _isMobile,
}) => {
  const { t } = useTranslation('sidebar');
  const { isAIMaster, displayName } = useProjectDisplay(project);
  const { projectStatus, processSessionData } = useSessionData(
    project,
    getAllSessions,
    activeSessions,
    currentTime
  );

  return (
    <div
      data-testid="project-item"
      key={project.name}
      className={cn(
        'md:space-y-1  border-b border-gray-200 dark:border-gray-700',
        isDeleting && 'opacity-50 pointer-events-none'
      )}
    >
      {/* ProjectViewModel Header */}
      <div className="group md:group">
        {/* Mobile ProjectViewModel Item */}
        <MobileProjectHeader
          project={project}
          isExpanded={isExpanded}
          isSelected={isSelected}
          isSessionFiltered={isSessionFiltered}
          isStarred={isStarred}
          isAIMaster={isAIMaster}
          displayName={displayName}
          editingProject={editingProject}
          editingName={editingName || ''}
          projectStatus={projectStatus}
          tasksEnabled={tasksEnabled}
          mcpServerStatus={mcpServerStatus}
          getAllSessions={getAllSessions}
          onToggleProject={onToggleProject || (() => {})}
          onEditingNameChange={onEditingNameChange || (() => {})}
          onSaveProjectName={onSaveProjectName || (() => {})}
          onCancelEditing={onCancelEditing || (() => {})}
          onToggleStarProject={onToggleStarProject || (() => {})}
          onDeleteProject={onDeleteProject || (() => {})}
          onStartEditing={onStartEditing || (() => {})}
          handleTouchClick={handleTouchClick || ((_cb) => () => {})}
          t={t}
        />

        {/* Desktop ProjectViewModel Item */}
        <DesktopProjectHeader
          project={project}
          isExpanded={isExpanded}
          isSelected={isSelected}
          isSessionFiltered={isSessionFiltered}
          isStarred={isStarred}
          isAIMaster={isAIMaster}
          displayName={displayName}
          editingProject={editingProject}
          editingName={editingName || ''}
          projectStatus={projectStatus}
          selectedProject={selectedProject}
          getAllSessions={getAllSessions}
          onProjectSelect={onProjectSelect || (() => {})}
          onToggleProject={onToggleProject || (() => {})}
          onContextMenu={onContextMenu || (() => {})}
          onEditingNameChange={onEditingNameChange || (() => {})}
          onSaveProjectName={onSaveProjectName || (() => {})}
          onCancelEditing={onCancelEditing || (() => {})}
          onToggleStarProject={onToggleStarProject || (() => {})}
          handleTouchClick={handleTouchClick || ((_cb) => () => {})}
          t={t}
        />
      </div>

      {/* Sessions List */}
      {isExpanded && (
        <SessionsList
          project={project}
          initialSessionsLoaded={initialSessionsLoaded || {}}
          loadingSessions={loadingSessions || {}}
          getAllSessions={getAllSessions}
          selectedSession={selectedSession}
          activeSessions={activeSessions || {}}
          currentTime={currentTime}
          editingSession={editingSession}
          editingSessionName={editingSessionName}
          isPinned={isPinned}
          onSessionClick={onSessionClick || (() => {})}
          onDeleteSession={showDeleteSessionConfirmation || (() => {})}
          onEditingSessionNameChange={onEditingSessionNameChange || (() => {})}
          onUpdateSessionSummary={onUpdateSessionSummary || (() => {})}
          onStartEditingSession={onStartEditingSession || (() => {})}
          onCancelEditingSession={onCancelEditingSession || (() => {})}
          onProjectSelect={onProjectSelect || (() => {})}
          onTogglePin={onTogglePin}
          handleTouchClick={handleTouchClick}
          loadMoreSessions={loadMoreSessions || (() => {})}
          onNewSession={onNewSession || (() => {})}
          pinnedMap={pinnedMap}
          processSessionData={processSessionData}
          formatTimeAgo={formatTimeAgo}
          t={t}
        />
      )}
    </div>
  );
};

export default ProjectItem;
