import { Copy, FolderTree, Pencil, Trash2 } from 'lucide-react';
import React, { useEffect, useCallback, useState, useRef } from 'react';
import ReactDOM from 'react-dom';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { ProjectViewModel } from '@shared/models';

const log = createLogger('FileTreeContextMenu');

interface FileItemForMenu {
  name: string;
  path: string;
  type: 'file' | 'directory';
}

export interface FileContextMenuState {
  item: FileItemForMenu;
  x: number;
  y: number;
}

interface FileTreeContextMenuProps {
  contextMenu: FileContextMenuState | null;
  onClose: () => void;
  selectedProject: ProjectViewModel;
  onRefresh: () => void;
}

const FileTreeContextMenu: React.FC<FileTreeContextMenuProps> = ({
  contextMenu,
  onClose,
  selectedProject,
  onRefresh,
}) => {
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const closeMenu = useCallback(() => {
    setRenaming(false);
    setDeleteConfirm(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!contextMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-file-context-menu]')) {
        closeMenu();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('contextmenu', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('contextmenu', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [contextMenu, closeMenu]);

  useEffect(() => {
    if (renaming && renameInputRef.current) {
      renameInputRef.current.focus();
      // Select filename without extension
      const dotIndex = renameValue.lastIndexOf('.');
      if (dotIndex > 0 && contextMenu?.item.type === 'file') {
        renameInputRef.current.setSelectionRange(0, dotIndex);
      } else {
        renameInputRef.current.select();
      }
    }
  }, [renaming, renameValue, contextMenu?.item.type]);

  if (!contextMenu) return null;

  const { item } = contextMenu;

  const getRelativePath = (fullPath: string): string => {
    const projectPath = selectedProject.path;
    if (fullPath.startsWith(projectPath)) {
      const rel = fullPath.slice(projectPath.length);
      return rel.startsWith('/') ? rel.slice(1) : rel;
    }
    return fullPath;
  };

  const handleCopyPath = async () => {
    await navigator.clipboard.writeText(item.path);
    closeMenu();
  };

  const handleCopyRelativePath = async () => {
    const relativePath = getRelativePath(item.path);
    await navigator.clipboard.writeText(relativePath);
    closeMenu();
  };

  const handleStartRename = () => {
    setRenameValue(item.name);
    setRenaming(true);
  };

  const handleRenameSubmit = async () => {
    if (!renameValue.trim() || renameValue === item.name) {
      setRenaming(false);
      return;
    }

    const parentDir = item.path.substring(0, item.path.lastIndexOf('/'));
    const newPath = `${parentDir}/${renameValue.trim()}`;

    try {
      const res = await api.renameFile(selectedProject.path, item.path, newPath);
      if (res.ok) {
        onRefresh();
      } else {
        const data = await res.json();
        log.error('rename failed', { error: data.error });
      }
    } catch (error) {
      log.error('rename error', { err: error });
    }
    closeMenu();
  };

  const handleDelete = async () => {
    if (!deleteConfirm) {
      setDeleteConfirm(true);
      return;
    }

    try {
      const res = await api.deleteFile(selectedProject.path, item.path);
      if (res.ok) {
        onRefresh();
      } else {
        const data = await res.json();
        log.error('delete failed', { error: data.error });
      }
    } catch (error) {
      log.error('delete error', { err: error });
    }
    closeMenu();
  };

  const menuContent = renaming ? (
    <div data-file-context-menu className="p-2">
      <input
        ref={renameInputRef}
        type="text"
        className="w-full px-2 py-1 text-sm bg-background border border-border rounded focus:outline-none focus:ring-1 focus:ring-ring"
        value={renameValue}
        onChange={(e) => setRenameValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            handleRenameSubmit();
          } else if (e.key === 'Escape') {
            setRenaming(false);
          }
          e.stopPropagation();
        }}
        onMouseDown={(e) => e.stopPropagation()}
      />
    </div>
  ) : (
    <>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={handleCopyPath}
      >
        <Copy className="w-4 h-4" />
        Copy Path
      </button>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={handleCopyRelativePath}
      >
        <FolderTree className="w-4 h-4" />
        Copy Relative Path
      </button>
      <div className="border-t border-border my-1" />
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
        onClick={handleStartRename}
      >
        <Pencil className="w-4 h-4" />
        Rename
      </button>
      <button
        className="w-full px-3 py-2 text-sm text-left hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400 flex items-center gap-2"
        onClick={handleDelete}
      >
        <Trash2 className="w-4 h-4" />
        {deleteConfirm ? 'Confirm Delete?' : 'Delete'}
      </button>
    </>
  );

  return ReactDOM.createPortal(
    <div
      data-file-context-menu
      className="fixed bg-card border border-border rounded-lg shadow-xl py-1 z-50 min-w-[180px]"
      style={{
        left: Math.min(contextMenu.x, window.innerWidth - 200),
        top: Math.min(contextMenu.y, window.innerHeight - 250),
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {menuContent}
    </div>,
    document.body
  );
};

export default FileTreeContextMenu;
