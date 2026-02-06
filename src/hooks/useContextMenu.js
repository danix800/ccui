import { useEffect } from 'react';

export const useContextMenu = (contextMenu, setContextMenu, copyToast, setCopyToast, t) => {

  // Close context menu when clicking outside
  useEffect(() => {
    if (contextMenu) {
      const handleClickOutside = () => setContextMenu(null);
      document.addEventListener('click', handleClickOutside);
      document.addEventListener('contextmenu', handleClickOutside);
      return () => {
        document.removeEventListener('click', handleClickOutside);
        document.removeEventListener('contextmenu', handleClickOutside);
      };
    }
  }, [contextMenu, setContextMenu]);

  const handleContextMenu = (e, project) => {
    e.preventDefault();
    e.stopPropagation();
    // Don't show context menu for AI Master projects
    const isAIMasterProject = (project) => {
      const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';
      const path = project.path || project.projectPath || project.fullPath || '';
      if (path.includes(AI_MASTER_PATH_MARKER)) return true;
      if (project.isVirtual && project.displayName === 'AI Master') return true;
      return false;
    };

    if (isAIMasterProject(project)) return;
    setContextMenu({
      project,
      x: e.clientX,
      y: e.clientY
    });
  };

  const closeContextMenu = () => {
    setContextMenu(null);
  };

  // Copy to clipboard with toast feedback
  const copyToClipboard = async (text, message) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast({ message });
      setTimeout(() => setCopyToast(null), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };

  // Context menu item handlers
  const handleContextMenuRename = (project, startEditing) => {
    closeContextMenu();
    startEditing(project);
  };

  const handleContextMenuCopyName = (project) => {
    closeContextMenu();
    const name = project.displayName || project.name;
    copyToClipboard(name, t('messages.copiedName'));
  };

  const handleContextMenuCopyPath = (project) => {
    closeContextMenu();
    copyToClipboard(project.fullPath, t('messages.copiedPath'));
  };

  const handleContextMenuDelete = (project, deleteProject, getAllSessions) => {
    closeContextMenu();
    deleteProject(project, getAllSessions);
  };

  const handleContextMenuDeleteAllSessions = (project, getAllSessions, setDeleteAllSessionsConfirmation) => {
    closeContextMenu();
    const sessionCount = getAllSessions(project).length;
    setDeleteAllSessionsConfirmation({ project, sessionCount });
  };

  return {
    handleContextMenu,
    closeContextMenu,
    copyToClipboard,
    handleContextMenuRename,
    handleContextMenuCopyName,
    handleContextMenuCopyPath,
    handleContextMenuDelete,
    handleContextMenuDeleteAllSessions
  };
};