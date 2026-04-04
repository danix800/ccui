import React from 'react';
import ReactDOM from 'react-dom';

import ProjectCreationWizard from '@/components/ProjectCreationWizard';
import CopyToast from '@/components/sidebar/CopyToast';
import DeleteAllSessionsConfirmationModal from '@/components/sidebar/DeleteAllSessionsConfirmationModal';
import DeleteConfirmationModal from '@/components/sidebar/DeleteConfirmationModal';
import ProjectContextMenu from '@/components/sidebar/ProjectContextMenu';
import SessionDeleteConfirmationModal from '@/components/sidebar/SessionDeleteConfirmationModal';

import type {
  ContextMenuState,
  CopyToastState,
  DeleteMultiSessionsConfirmation,
  SessionDeleteConfirmation,
} from '@/types/hooks';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface SidebarModalsProps {
  contextMenu?: ContextMenuState | null;
  copyToast?: CopyToastState | null;
  deleteAllSessionsConfirmation?: DeleteMultiSessionsConfirmation | null;
  deleteConfirmation?: DeleteMultiSessionsConfirmation | null;
  showNewProject?: boolean;
  sessionDeleteConfirmation?: SessionDeleteConfirmation | null;
  getAllSessions?: (project: ProjectViewModel) => SessionListItem[];
  onCancelDeleteAllSessions?: () => void;
  onCancelDeleteProject?: () => void;
  onCancelDeleteSession?: () => void;
  onCloseNewProject?: () => void;
  onConfirmDeleteAllSessions?: () => void;
  onConfirmDeleteProject?: () => void;
  onConfirmDeleteSession?: () => void;
  onContextMenuCopyName?: (project: ProjectViewModel) => void;
  onContextMenuCopyPath?: (project: ProjectViewModel) => void;
  onContextMenuCopyJsonlProjectPath?: (project: ProjectViewModel) => void;
  onContextMenuDelete?: (project: ProjectViewModel) => void;
  onContextMenuDeleteAllSessions?: (project: ProjectViewModel) => void;
  onContextMenuRename?: (
    project: ProjectViewModel,
    startEditing: (p: ProjectViewModel) => void
  ) => void;
  onProjectCreated?: (project?: ProjectViewModel) => void;
}

/**
 * Component that groups all sidebar-related modals and overlays
 */
const SidebarModals: React.FC<SidebarModalsProps> = ({
  // ProjectViewModel Creation Wizard
  showNewProject,
  onCloseNewProject,
  onProjectCreated,

  // Delete Confirmation Modal
  deleteConfirmation,
  onCancelDeleteProject,
  onConfirmDeleteProject,

  // Context Menu
  contextMenu,
  onContextMenuRename,
  onContextMenuCopyName,
  onContextMenuCopyPath,
  onContextMenuCopyJsonlProjectPath,
  onContextMenuDeleteAllSessions,
  onContextMenuDelete,
  getAllSessions,

  // Copy Toast
  copyToast,

  // SessionListItem Delete Modal
  sessionDeleteConfirmation,
  onCancelDeleteSession,
  onConfirmDeleteSession,

  // Delete All Sessions Modal
  deleteAllSessionsConfirmation,
  onCancelDeleteAllSessions,
  onConfirmDeleteAllSessions,
}: SidebarModalsProps) => {
  return (
    <>
      {/* ProjectViewModel Creation Wizard Modal - Rendered via Portal at document root for full-screen on mobile */}
      {showNewProject &&
        ReactDOM.createPortal(
          <ProjectCreationWizard onClose={onCloseNewProject} onProjectCreated={onProjectCreated} />,
          document.body
        )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmationModal
        deleteConfirmation={deleteConfirmation}
        onCancel={onCancelDeleteProject}
        onConfirm={onConfirmDeleteProject}
      />

      {/* ProjectViewModel Context Menu */}
      <ProjectContextMenu
        contextMenu={contextMenu}
        onRename={onContextMenuRename}
        onCopyName={onContextMenuCopyName}
        onCopyPath={onContextMenuCopyPath}
        onCopyJsonlProjectPath={onContextMenuCopyJsonlProjectPath}
        onDeleteAllSessions={onContextMenuDeleteAllSessions}
        onDelete={onContextMenuDelete}
        getAllSessions={getAllSessions}
      />

      {/* Copy Toast Notification */}
      <CopyToast copyToast={copyToast} />

      {/* SessionListItem Delete Confirmation Modal */}
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={sessionDeleteConfirmation}
        onCancel={onCancelDeleteSession}
        onConfirm={onConfirmDeleteSession}
      />

      {/* Delete All Sessions Confirmation Modal */}
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={deleteAllSessionsConfirmation}
        onCancel={onCancelDeleteAllSessions}
        onConfirm={onConfirmDeleteAllSessions}
      />
    </>
  );
};

export default SidebarModals;
