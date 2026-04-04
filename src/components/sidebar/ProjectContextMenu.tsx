import { Edit3, MessageSquare, Folder, FolderOpen, Trash2 } from 'lucide-react';
import React from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';

import { cn } from '@/utils/twUtils';

import type { ContextMenuState } from '@/types/hooks';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface ProjectContextMenuProps {
  contextMenu?: ContextMenuState | null;
  getAllSessions?: (project: ProjectViewModel) => SessionListItem[];
  onCopyName?: (project: ProjectViewModel) => void;
  onCopyPath?: (project: ProjectViewModel) => void;
  onCopyJsonlProjectPath?: (project: ProjectViewModel) => void;
  onDelete?: (project: ProjectViewModel) => void;
  onDeleteAllSessions?: (project: ProjectViewModel) => void;
  onRename?: (project: ProjectViewModel, startEditing: (p: ProjectViewModel) => void) => void;
}

const ProjectContextMenu: React.FC<ProjectContextMenuProps> = ({
  contextMenu,
  onRename,
  onCopyName,
  onCopyPath,
  onCopyJsonlProjectPath,
  onDeleteAllSessions,
  onDelete,
  getAllSessions,
}) => {
  const { t } = useTranslation('sidebar');

  if (!contextMenu) return null;

  const sessionCount = getAllSessions?.(contextMenu.project).length ?? 0;

  return ReactDOM.createPortal(
    <div
      className="fixed bg-card border border-border rounded-lg shadow-xl py-1 z-50 min-w-[160px]"
      style={{
        left: Math.min(contextMenu.x, window.innerWidth - 180),
        top: Math.min(contextMenu.y, window.innerHeight - 200),
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={() => onRename?.(contextMenu.project, (_p) => {})}
      >
        <Edit3 className="w-4 h-4" />
        {t('contextMenu.rename')}
      </button>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={() => onCopyName?.(contextMenu.project)}
      >
        <MessageSquare className="w-4 h-4" />
        {t('contextMenu.copyName')}
      </button>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={() => onCopyPath?.(contextMenu.project)}
      >
        <Folder className="w-4 h-4" />
        {t('contextMenu.copyPath')}
      </button>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={() => onCopyJsonlProjectPath?.(contextMenu.project)}
      >
        <FolderOpen className="w-4 h-4" />
        {t('contextMenu.copyJsonlProjectPath')}
      </button>
      <div className="border-t border-border my-1" />
      <button
        className={cn(
          'w-full px-3 py-2 text-sm text-left flex items-center gap-2',
          sessionCount > 0
            ? 'hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400'
            : 'text-muted-foreground/50 cursor-not-allowed'
        )}
        onClick={() => sessionCount > 0 && onDeleteAllSessions?.(contextMenu.project)}
        disabled={sessionCount === 0}
      >
        <Trash2 className="w-4 h-4" />
        {t('contextMenu.deleteAllSessions')}
      </button>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400 flex items-center gap-2"
        onClick={() => onDelete?.(contextMenu.project)}
      >
        <Trash2 className="w-4 h-4" />
        {t('contextMenu.delete')}
      </button>
    </div>,
    document.body
  );
};

export default ProjectContextMenu;
