import React from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../../utils/twUtils';

import DesktopProjectHeader from './components/DesktopProjectHeader';
import MobileProjectHeader from './components/MobileProjectHeader';
import SessionsList from './components/SessionsList';
import { useProjectDisplay, formatTimeAgo } from './hooks/useProjectDisplay';
import { useSessionData } from './hooks/useSessionData';

import type { Project, Session } from '../../types/components';

interface ActiveSessionStatus {
  status: string;
  projectPath?: string;
  lastActivity?: string;
  lastUserInput?: string | null;
}

interface ProjectItemProps {
  activeSessions?: Record<string, ActiveSessionStatus> | string[];
  currentTime?: Date | number;
  editingName?: string | null;
  editingProject?: string | null;
  editingSession?: string | null;
  editingSessionName?: string;
  getAllSessions: (projectName: string) => Session[];
  handleTouchClick?: (handler: () => void) => (e: any) => void;
  initialSessionsLoaded?: Record<string, boolean>;
  isDeleting?: boolean;
  isExpanded?: boolean;
  isMobile?: boolean;
  isSelected?: boolean;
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
  onProjectSelect: (project: Project) => void;
  onSaveProjectName: (projectName: string, newName: string) => void;
  onSessionClick: (session: Session, projectName: string) => void;
  onStartEditing: (projectName: string) => void;
  onStartEditingSession: (session: Session) => void;
  onToggleProject: (projectName: string) => void;
  onToggleStarProject?: (projectName: string) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, name: string) => void;
  project: Project;
  selectedProject?: Project | null;
  selectedSession?: Session | null;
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
  isMobile: _isMobile,
}) => {
  const { t } = useTranslation('sidebar');
  const { isAIMaster, displayName } = useProjectDisplay(project);
  const { projectStatus, processSessionData } = useSessionData(
    project,
    getAllSessions,
    activeSessions,
    currentTime || Date.now()
  );

  return (
    <div
      data-testid="project-item"
      key={project.name}
      className={cn('md:space-y-1', isDeleting && 'opacity-50 pointer-events-none')}
    >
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
          editingName={editingName || ''}
          projectStatus={projectStatus as any}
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

        {/* Desktop Project Item */}
        <DesktopProjectHeader
          project={project}
          isExpanded={isExpanded}
          isSelected={isSelected}
          isStarred={isStarred}
          isAIMaster={isAIMaster}
          displayName={displayName}
          editingProject={editingProject}
          editingName={editingName || ''}
          projectStatus={projectStatus as any}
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
          currentTime={currentTime || Date.now()}
          editingSession={editingSession}
          editingSessionName={editingSessionName}
          onSessionClick={onSessionClick || (() => {})}
          onDeleteSession={showDeleteSessionConfirmation || (() => {})}
          onEditingSessionNameChange={onEditingSessionNameChange || (() => {})}
          onUpdateSessionSummary={onUpdateSessionSummary || (() => {})}
          onStartEditingSession={onStartEditingSession || (() => {})}
          onCancelEditingSession={onCancelEditingSession || (() => {})}
          onProjectSelect={onProjectSelect || (() => {})}
          handleTouchClick={handleTouchClick}
          loadMoreSessions={loadMoreSessions || (() => {})}
          onNewSession={onNewSession || (() => {})}
          processSessionData={processSessionData}
          formatTimeAgo={formatTimeAgo as any}
          t={t}
        />
      )}
    </div>
  );
};

export default ProjectItem;
