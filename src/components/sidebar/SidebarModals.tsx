import React from 'react';
import ReactDOM from 'react-dom';
import type { Project, Session } from '../../types/components';

interface SidebarModalsProps {
  // Context Menu
  contextMenu?: any;
  // Copy Toast
  copyToast?: any;
  // Delete All Sessions Modal
  deleteAllSessionsConfirmation?: any;
  // Delete Confirmation Modal
  deleteConfirmation?: any;
  // Project Creation Wizard
  showNewProject?: any;
  // Session Delete Modal
  sessionDeleteConfirmation?: any;
  getAllSessions?: any;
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
  onContextMenuRename?: (project: Project) => void;
  onProjectCreated?: (project?: Project) => void;
}

import ProjectCreationWizard from '../ProjectCreationWizard';
import DeleteConfirmationModal from './DeleteConfirmationModal';
import ProjectContextMenu from './ProjectContextMenu';
import CopyToast from './CopyToast';
import SessionDeleteConfirmationModal from './SessionDeleteConfirmationModal';
import DeleteAllSessionsConfirmationModal from './DeleteAllSessionsConfirmationModal';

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
