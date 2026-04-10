import { Folder, List, TableProperties, Eye, Search, X, Image } from 'lucide-react';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import CodeEditor from '@/components/CodeEditor';
import FileTreeContextMenu from '@/components/FileTree/FileTreeContextMenu';
import { FileTreeRenderers } from '@/components/FileTree/FileTreeRenderers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useFileTreeData, useFileTreeViewMode, useFileSearch } from '@/hooks/useFileOperations';
import { authenticatedFetch } from '@/utils/api';
import { isImageFile } from '@/utils/fileUtils';
import { pathToProjectName } from '@shared/utils/project-name';

import type { FileItem } from '@/components/CodeEditor';
import type { FileContextMenuState } from '@/components/FileTree/FileTreeContextMenu';
import type { ProjectViewModel } from '@shared/models';

interface FileTreeProps {
  selectedProject: ProjectViewModel | null;
}

/** Inline image preview for the right panel */
const InlineImageViewer: React.FC<{ file: FileItem; onClose: () => void }> = ({
  file,
  onClose,
}) => {
  const imagePath = `/api/projects/${pathToProjectName(file.projectName)}/files/content?path=${encodeURIComponent(file.path)}`;
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | undefined;
    const controller = new AbortController();

    const loadImage = async () => {
      try {
        setLoading(true);
        setError(null);
        setImageUrl(null);
        const response = await authenticatedFetch(imagePath, { signal: controller.signal });
        if (!response.ok) throw new Error(`Failed: ${response.status}`);
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError('Unable to load image');
      } finally {
        setLoading(false);
      }
    };

    loadImage();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imagePath]);

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <Image className="w-4 h-4 text-purple-500 flex-shrink-0" />
          <span className="text-sm font-medium truncate">{file.name}</span>
        </div>
        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>
      {/* Image content */}
      <div className="flex-1 flex items-center justify-center p-4 bg-muted/30 overflow-auto">
        {loading && <p className="text-sm text-muted-foreground">Loading image...</p>}
        {!loading && imageUrl && (
          <img
            src={imageUrl}
            alt={file.name}
            className="max-w-full max-h-full object-contain rounded shadow-md"
          />
        )}
        {!loading && !imageUrl && (
          <div className="text-center text-muted-foreground">
            <p className="text-sm">{error || 'Unable to load image'}</p>
            <p className="text-xs mt-1 break-all">{file.path}</p>
          </div>
        )}
      </div>
      {/* Footer */}
      <div className="px-4 py-2 border-t border-border">
        <p className="text-xs text-muted-foreground truncate">{file.path}</p>
      </div>
    </div>
  );
};

const FileTree: React.FC<FileTreeProps> = ({ selectedProject }) => {
  const { t } = useTranslation();
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);
  const [selectedImage, setSelectedImage] = useState<FileItem | null>(null);
  const [contextMenu, setContextMenu] = useState<FileContextMenuState | null>(null);

  // Use custom hooks for data management
  const { files, loading, expandedDirs, setExpandedDirs, toggleDirectory, fetchFiles } =
    useFileTreeData(selectedProject);
  const { searchQuery, setSearchQuery, filteredFiles, expandMatchingDirectories } =
    useFileSearch(files);
  const { viewMode, changeViewMode } = useFileTreeViewMode();

  const hasOpenFile = selectedFile !== null || selectedImage !== null;

  // Draggable resize divider
  const [panelWidth, setPanelWidth] = useState(280);
  const isDragging = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const newWidth = Math.min(Math.max(e.clientX - rect.left, 180), 600);
      setPanelWidth(newWidth);
    };

    const handleMouseUp = () => {
      if (isDragging.current) {
        isDragging.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, item: { name: string; path: string; type: 'file' | 'directory' }) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ item, x: e.clientX, y: e.clientY });
    },
    []
  );

  // When opening a file, close image; when opening image, close file
  const handleSetSelectedFile = useCallback(
    (file: FileItem | null) => {
      if (file) setSelectedImage(null);
      setSelectedFile(file);
    },
    [setSelectedFile, setSelectedImage]
  );

  const handleSetSelectedImage = useCallback(
    (file: FileItem | null) => {
      if (file) setSelectedFile(null);
      setSelectedImage(file);
    },
    [setSelectedFile, setSelectedImage]
  );

  // Auto-expand directories when search matches are found
  useEffect(() => {
    if (searchQuery.trim() && filteredFiles.length > 0) {
      expandMatchingDirectories(filteredFiles, setExpandedDirs);
    }
  }, [filteredFiles, searchQuery, expandMatchingDirectories, setExpandedDirs]);

  // Early return if no project selected
  if (!selectedProject) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        <p>Select a project to view files</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-muted-foreground">{t('fileTree.loading')}</div>
      </div>
    );
  }

  // Determine what's shown in the right panel
  const activeFileName = selectedFile?.name ?? selectedImage?.name ?? null;
  const isActiveImage = selectedImage !== null && activeFileName !== null;

  return (
    <div ref={containerRef} className="h-full flex flex-row bg-card">
      {/* Left Panel - File Tree */}
      <div
        className={`flex flex-col border-r border-border ${hasOpenFile ? 'flex-shrink-0' : 'w-full'}`}
        style={hasOpenFile ? { width: `${panelWidth}px` } : undefined}
      >
        {/* Header with Search and View Mode Toggle */}
        <div className="p-3 border-b border-border space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-foreground">{t('fileTree.files')}</h3>
            <div className="flex gap-0.5">
              <Button
                variant={viewMode === 'simple' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => changeViewMode('simple')}
                title={t('fileTree.simpleView')}
              >
                <List className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant={viewMode === 'compact' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => changeViewMode('compact')}
                title={t('fileTree.compactView')}
              >
                <Eye className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant={viewMode === 'detailed' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => changeViewMode('detailed')}
                title={t('fileTree.detailedView')}
              >
                <TableProperties className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              type="text"
              placeholder={t('fileTree.searchPlaceholder')}
              value={searchQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
              className="pl-7 pr-7 h-7 text-sm"
            />
            {searchQuery && (
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-0.5 top-1/2 transform -translate-y-1/2 h-6 w-6 p-0 hover:bg-accent"
                onClick={() => setSearchQuery('')}
                title={t('fileTree.clearSearch')}
              >
                <X className="w-3 h-3" />
              </Button>
            )}
          </div>
        </div>

        {/* Column Headers for Detailed View */}
        {viewMode === 'detailed' && filteredFiles.length > 0 && (
          <div className="px-3 pt-2 pb-1 border-b border-border">
            <div className="grid grid-cols-12 gap-2 px-2 text-xs font-medium text-muted-foreground">
              <div className="col-span-5">{t('fileTree.name')}</div>
              <div className="col-span-2">{t('fileTree.size')}</div>
              <div className="col-span-3">{t('fileTree.modified')}</div>
              <div className="col-span-2">{t('fileTree.permissions')}</div>
            </div>
          </div>
        )}

        {/* File List */}
        <ScrollArea className="flex-1 p-2">
          {files.length === 0 ? (
            <div className="text-center py-8">
              <div className="w-12 h-12 bg-muted rounded-lg flex items-center justify-center mx-auto mb-3">
                <Folder className="w-6 h-6 text-muted-foreground" />
              </div>
              <h4 className="font-medium text-foreground mb-1">{t('fileTree.noFilesFound')}</h4>
              <p className="text-sm text-muted-foreground">{t('fileTree.checkProjectPath')}</p>
            </div>
          ) : filteredFiles.length === 0 && searchQuery ? (
            <div className="text-center py-8">
              <div className="w-12 h-12 bg-muted rounded-lg flex items-center justify-center mx-auto mb-3">
                <Search className="w-6 h-6 text-muted-foreground" />
              </div>
              <h4 className="font-medium text-foreground mb-1">{t('fileTree.noMatchesFound')}</h4>
              <p className="text-sm text-muted-foreground">{t('fileTree.tryDifferentSearch')}</p>
            </div>
          ) : (
            <div className={viewMode === 'detailed' ? '' : 'space-y-0.5'}>
              {viewMode === 'simple' &&
                FileTreeRenderers.renderSimple(
                  filteredFiles,
                  0,
                  selectedProject,
                  expandedDirs,
                  toggleDirectory,
                  handleSetSelectedImage,
                  handleSetSelectedFile,
                  handleContextMenu
                )}
              {viewMode === 'compact' &&
                FileTreeRenderers.renderCompact(
                  filteredFiles,
                  0,
                  selectedProject,
                  expandedDirs,
                  toggleDirectory,
                  handleSetSelectedImage,
                  handleSetSelectedFile,
                  handleContextMenu
                )}
              {viewMode === 'detailed' &&
                FileTreeRenderers.renderDetailed(
                  filteredFiles,
                  0,
                  selectedProject,
                  expandedDirs,
                  toggleDirectory,
                  handleSetSelectedImage,
                  handleSetSelectedFile,
                  t,
                  handleContextMenu
                )}
            </div>
          )}
        </ScrollArea>
      </div>

      {/* Drag Handle */}
      {hasOpenFile && (
        <div
          className="w-1 cursor-col-resize flex-shrink-0 group hover:bg-primary/50"
          onMouseDown={handleDragStart}
        >
          <div className="h-full w-full group-hover:bg-primary/30" />
        </div>
      )}

      {/* Right Panel - Editor / Image Viewer / Empty State */}
      {hasOpenFile ? (
        <div className="flex-1 min-w-0">
          {selectedFile && !isImageFile(selectedFile.name) && (
            <CodeEditor
              file={selectedFile}
              onClose={() => setSelectedFile(null)}
              projectPath={selectedFile.path}
              isSidebar={true}
            />
          )}
          {selectedImage && isActiveImage && (
            <InlineImageViewer file={selectedImage} onClose={() => setSelectedImage(null)} />
          )}
        </div>
      ) : (
        <div className="flex-1 min-w-0 hidden" />
      )}

      {/* File Context Menu */}
      {selectedProject && (
        <FileTreeContextMenu
          contextMenu={contextMenu}
          onClose={() => setContextMenu(null)}
          selectedProject={selectedProject}
          onRefresh={fetchFiles}
        />
      )}
    </div>
  );
};

export default FileTree;
