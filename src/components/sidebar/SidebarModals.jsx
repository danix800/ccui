import React from 'react';
import ReactDOM from 'react-dom';

import ProjectCreationWizard from '../ProjectCreationWizard';
import DeleteConfirmationModal from './DeleteConfirmationModal';
import ProjectContextMenu from './ProjectContextMenu';
import CopyToast from './CopyToast';
import SessionDeleteConfirmationModal from './SessionDeleteConfirmationModal';
import DeleteAllSessionsConfirmationModal from './DeleteAllSessionsConfirmationModal';

/**
 * Component that groups all sidebar-related modals and overlays
 */
const SidebarModals = ({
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
  onConfirmDeleteAllSessions
}) => {
  return (
    <>
      {/* Project Creation Wizard Modal - Rendered via Portal at document root for full-screen on mobile */}
      {showNewProject && ReactDOM.createPortal(
        <ProjectCreationWizard
          onClose={onCloseNewProject}
          onProjectCreated={onProjectCreated}
        />,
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