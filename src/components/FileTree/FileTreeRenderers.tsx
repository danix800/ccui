import { Folder, FolderOpen, File, FileText, FileCode } from 'lucide-react';
import React from 'react';

import { Button } from '@/components/ui/button';
import { isImageFile, formatFileSize, formatRelativeTime } from '@/utils/fileUtils';
import { cn } from '@/utils/twUtils';

import type { ProjectViewModel } from '@shared/models';

interface FileItem {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  modified?: string | number;
  permissionsRwx?: string;
  children?: FileItem[];
}

interface SelectedFile {
  name: string;
  path: string;
  projectPath: string;
  projectName: string;
}

type TranslationFunction = (key: string) => string;

type ContextMenuHandler = (e: React.MouseEvent, item: FileItem) => void;

const getFileIcon = (filename: string): React.ReactNode => {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';

  const codeExtensions = [
    'js',
    'jsx',
    'ts',
    'tsx',
    'py',
    'java',
    'cpp',
    'c',
    'php',
    'rb',
    'go',
    'rs',
  ];
  const docExtensions = ['md', 'txt', 'doc', 'pdf'];
  const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp'];

  if (codeExtensions.includes(ext)) {
    return <FileCode className="w-4 h-4 text-green-500 flex-shrink-0" />;
  } else if (docExtensions.includes(ext)) {
    return <FileText className="w-4 h-4 text-blue-500 flex-shrink-0" />;
  } else if (imageExtensions.includes(ext)) {
    return <File className="w-4 h-4 text-purple-500 flex-shrink-0" />;
  } else {
    return <File className="w-4 h-4 text-muted-foreground flex-shrink-0" />;
  }
};

const handleItemClick = (
  item: FileItem,
  selectedProject: ProjectViewModel,
  expandedDirs: Set<string>,
  toggleDirectory: (path: string) => void,
  setSelectedImage: (file: SelectedFile) => void,
  setSelectedFile: (file: SelectedFile) => void
): void => {
  if (item.type === 'directory') {
    toggleDirectory(item.path);
  } else if (isImageFile(item.name)) {
    setSelectedImage({
      name: item.name,
      path: item.path,
      projectPath: selectedProject.path,
      projectName: selectedProject.name,
    });
  } else {
    setSelectedFile({
      name: item.name,
      path: item.path,
      projectPath: selectedProject.path,
      projectName: selectedProject.name,
    });
  }
};

export const FileTreeRenderers = {
  // Simple tree view (default)
  renderSimple: (
    items: FileItem[],
    level: number = 0,
    selectedProject: ProjectViewModel,
    expandedDirs: Set<string>,
    toggleDirectory: (path: string) => void,
    setSelectedImage: (file: SelectedFile) => void,
    setSelectedFile: (file: SelectedFile) => void,
    onContextMenu?: ContextMenuHandler
  ): React.ReactNode[] => {
    return items.map((item: FileItem) => (
      <div key={item.path} className="select-none">
        <Button
          variant="ghost"
          className={cn('w-full justify-start p-2 h-auto font-normal text-left hover:bg-accent')}
          style={{ paddingLeft: `${level * 16 + 12}px` }}
          onClick={() =>
            handleItemClick(
              item,
              selectedProject,
              expandedDirs,
              toggleDirectory,
              setSelectedImage,
              setSelectedFile
            )
          }
          onContextMenu={(e) => onContextMenu?.(e, item)}
        >
          <div className="flex items-center gap-2 min-w-0 w-full">
            {item.type === 'directory' ? (
              expandedDirs.has(item.path) ? (
                <FolderOpen className="w-4 h-4 text-blue-500 flex-shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              )
            ) : (
              getFileIcon(item.name)
            )}
            <span className="text-sm truncate text-foreground">{item.name}</span>
          </div>
        </Button>

        {item.type === 'directory' &&
          expandedDirs.has(item.path) &&
          item.children &&
          item.children.length > 0 && (
            <div>
              {FileTreeRenderers.renderSimple(
                item.children,
                level + 1,
                selectedProject,
                expandedDirs,
                toggleDirectory,
                setSelectedImage,
                setSelectedFile,
                onContextMenu
              )}
            </div>
          )}
      </div>
    ));
  },

  // Detailed table view
  renderDetailed: (
    items: FileItem[],
    level: number = 0,
    selectedProject: ProjectViewModel,
    expandedDirs: Set<string>,
    toggleDirectory: (path: string) => void,
    setSelectedImage: (file: SelectedFile) => void,
    setSelectedFile: (file: SelectedFile) => void,
    t: TranslationFunction,
    onContextMenu?: ContextMenuHandler
  ): React.ReactNode[] => {
    return items.map((item: FileItem) => (
      <div key={item.path} className="select-none">
        <div
          className={cn('grid grid-cols-12 gap-2 p-2 hover:bg-accent cursor-pointer items-center')}
          style={{ paddingLeft: `${level * 16 + 12}px` }}
          onClick={() =>
            handleItemClick(
              item,
              selectedProject,
              expandedDirs,
              toggleDirectory,
              setSelectedImage,
              setSelectedFile
            )
          }
          onContextMenu={(e) => onContextMenu?.(e, item)}
        >
          <div className="col-span-5 flex items-center gap-2 min-w-0">
            {item.type === 'directory' ? (
              expandedDirs.has(item.path) ? (
                <FolderOpen className="w-4 h-4 text-blue-500 flex-shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              )
            ) : (
              getFileIcon(item.name)
            )}
            <span className="text-sm truncate text-foreground">{item.name}</span>
          </div>
          <div className="col-span-2 text-sm text-muted-foreground">
            {item.type === 'file' ? formatFileSize(item.size ?? 0) : '-'}
          </div>
          <div className="col-span-3 text-sm text-muted-foreground">
            {formatRelativeTime(item.modified ? String(item.modified) : null, t)}
          </div>
          <div className="col-span-2 text-sm text-muted-foreground font-mono">
            {item.permissionsRwx || '-'}
          </div>
        </div>

        {item.type === 'directory' &&
          expandedDirs.has(item.path) &&
          item.children &&
          FileTreeRenderers.renderDetailed(
            item.children,
            level + 1,
            selectedProject,
            expandedDirs,
            toggleDirectory,
            setSelectedImage,
            setSelectedFile,
            t,
            onContextMenu
          )}
      </div>
    ));
  },

  // Compact view with inline details
  renderCompact: (
    items: FileItem[],
    level: number = 0,
    selectedProject: ProjectViewModel,
    expandedDirs: Set<string>,
    toggleDirectory: (path: string) => void,
    setSelectedImage: (file: SelectedFile) => void,
    setSelectedFile: (file: SelectedFile) => void,
    onContextMenu?: ContextMenuHandler
  ): React.ReactNode[] => {
    return items.map((item: FileItem) => (
      <div key={item.path} className="select-none">
        <div
          className={cn('flex items-center justify-between p-2 hover:bg-accent cursor-pointer')}
          style={{ paddingLeft: `${level * 16 + 12}px` }}
          onClick={() =>
            handleItemClick(
              item,
              selectedProject,
              expandedDirs,
              toggleDirectory,
              setSelectedImage,
              setSelectedFile
            )
          }
          onContextMenu={(e) => onContextMenu?.(e, item)}
        >
          <div className="flex items-center gap-2 min-w-0">
            {item.type === 'directory' ? (
              expandedDirs.has(item.path) ? (
                <FolderOpen className="w-4 h-4 text-blue-500 flex-shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              )
            ) : (
              getFileIcon(item.name)
            )}
            <span className="text-sm truncate text-foreground">{item.name}</span>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            {item.type === 'file' && (
              <>
                <span>{formatFileSize(item.size ?? 0)}</span>
                <span className="font-mono">{item.permissionsRwx}</span>
              </>
            )}
          </div>
        </div>

        {item.type === 'directory' &&
          expandedDirs.has(item.path) &&
          item.children &&
          FileTreeRenderers.renderCompact(
            item.children,
            level + 1,
            selectedProject,
            expandedDirs,
            toggleDirectory,
            setSelectedImage,
            setSelectedFile,
            onContextMenu
          )}
      </div>
    ));
  },
};
