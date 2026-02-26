import React from 'react';
import ReactDOM from 'react-dom';

import ProjectCreationWizard from '../ProjectCreationWizard';

import CopyToast from './CopyToast';
import DeleteAllSessionsConfirmationModal from './DeleteAllSessionsConfirmationModal';
import DeleteConfirmationModal from './DeleteConfirmationModal';
import ProjectContextMenu from './ProjectContextMenu';
import SessionDeleteConfirmationModal from './SessionDeleteConfirmationModal';

import type { Project, Session } from '../../types/components';
import type {
  ContextMenuState,
  CopyToastState,
  DeleteMultiSessionsConfirmation,
  SessionDeleteConfirmation,
} from '@/types/hooks';

interface SidebarModalsProps {
  contextMenu?: ContextMenuState | null;
  copyToast?: CopyToastState | null;
  deleteAllSessionsConfirmation?: DeleteMultiSessionsConfirmation | null;
  deleteConfirmation?: DeleteMultiSessionsConfirmation | null;
  showNewProject?: boolean;
  sessionDeleteConfirmation?: SessionDeleteConfirmation | null;
  getAllSessions?: (project: Project) => Session[];
  onCancelDeleteAllSessions?: () => void;
  onCancelDeleteProject?: () => void;
  onCancelDeleteSession?: () => void;
  onCloseNewProject?: () => void;
  onConfirmDeleteAllSessions?: () => void;
  onConfirmDeleteProject?: () => void;
  onConfirmDeleteSession?: () => void;
  onContextMenuCopyName?: (project: Project) => void;
  onContextMenuCopyPath?: (project: Project) => void;
  onContextMenuDelete?: (project: Project) => void;
  onContextMenuDeleteAllSessions?: (project: Project) => void;
  onContextMenuRename?: (project: Project, startEditing: (p: Project) => void) => void;
  onProjectCreated?: (project?: Project) => void;
}

/**
 * Component that groups all sidebar-related modals and overlays
 */
const SidebarModals: React.FC<SidebarModalsProps> = ({
  // Project Creation Wizard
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
  onContextMenuDeleteAllSessions,
  onContextMenuDelete,
  getAllSessions,

  // Copy Toast
  copyToast,

  // Session Delete Modal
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
      {/* Project Creation Wizard Modal - Rendered via Portal at document root for full-screen on mobile */}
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

      {/* Project Context Menu */}
      <ProjectContextMenu
        contextMenu={contextMenu}
        onRename={onContextMenuRename}
        onCopyName={onContextMenuCopyName}
        onCopyPath={onContextMenuCopyPath}
        onDeleteAllSessions={onContextMenuDeleteAllSessions}
        onDelete={onContextMenuDelete}
        getAllSessions={getAllSessions}
      />

      {/* Copy Toast Notification */}
      <CopyToast copyToast={copyToast} />

      {/* Session Delete Confirmation Modal */}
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
