import { Folder, List, TableProperties, Eye, Search, X } from 'lucide-react';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import CodeEditor from '@/components/CodeEditor';
import { FileTreeRenderers } from '@/components/FileTree/FileTreeRenderers';
import ImageViewer from '@/components/ImageViewer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useFileTreeData, useFileTreeViewMode, useFileSearch } from '@/hooks/useFileOperations';

import type { FileItem } from '@/components/CodeEditor';
import type { ProjectViewModel } from '@shared/models';

interface FileTreeProps {
  selectedProject: ProjectViewModel | null;
}

const FileTree: React.FC<FileTreeProps> = ({ selectedProject }) => {
  const { t } = useTranslation();
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);
  const [selectedImage, setSelectedImage] = useState<FileItem | null>(null);

  // Use custom hooks for data management
  const { files, loading, expandedDirs, setExpandedDirs, toggleDirectory } =
    useFileTreeData(selectedProject);
  const { searchQuery, setSearchQuery, filteredFiles, expandMatchingDirectories } =
    useFileSearch(files);
  const { viewMode, changeViewMode } = useFileTreeViewMode();

  // Auto-expand directories when search matches are found
  useEffect(() => {
    if (searchQuery.trim() && filteredFiles.length > 0) {
      expandMatchingDirectories(filteredFiles, setExpandedDirs);
    }
  }, [filteredFiles, searchQuery, expandMatchingDirectories, setExpandedDirs]);

  // Early return if no project selected
  if (!selectedProject) {
    return (
      <div className="h-full flex items-center justify-center text-gray-500 dark:text-gray-400">
        <p>Select a project to view files</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-gray-500 dark:text-gray-400">{t('fileTree.loading')}</div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-card">
      {/* Header with Search and View Mode Toggle */}
      <div className="p-4 border-b border-border space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-foreground">{t('fileTree.files')}</h3>
          <div className="flex gap-1">
            <Button
              variant={viewMode === 'simple' ? 'default' : 'ghost'}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => changeViewMode('simple')}
              title={t('fileTree.simpleView')}
            >
              <List className="w-4 h-4" />
            </Button>
            <Button
              variant={viewMode === 'compact' ? 'default' : 'ghost'}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => changeViewMode('compact')}
              title={t('fileTree.compactView')}
            >
              <Eye className="w-4 h-4" />
            </Button>
            <Button
              variant={viewMode === 'detailed' ? 'default' : 'ghost'}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => changeViewMode('detailed')}
              title={t('fileTree.detailedView')}
            >
              <TableProperties className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={t('fileTree.searchPlaceholder')}
            value={searchQuery}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
            className="pl-8 pr-8 h-8 text-sm"
          />
          {searchQuery && (
            <Button
              variant="ghost"
              size="sm"
              className="absolute right-1 top-1/2 transform -translate-y-1/2 h-6 w-6 p-0 hover:bg-accent"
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
        <div className="px-4 pt-2 pb-1 border-b border-border">
          <div className="grid grid-cols-12 gap-2 px-2 text-xs font-medium text-muted-foreground">
            <div className="col-span-5">{t('fileTree.name')}</div>
            <div className="col-span-2">{t('fileTree.size')}</div>
            <div className="col-span-3">{t('fileTree.modified')}</div>
            <div className="col-span-2">{t('fileTree.permissions')}</div>
          </div>
        </div>
      )}

      <ScrollArea className="flex-1 p-4">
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
          <div className={viewMode === 'detailed' ? '' : 'space-y-1'}>
            {viewMode === 'simple' &&
              FileTreeRenderers.renderSimple(
                filteredFiles,
                0,
                selectedProject,
                expandedDirs,
                toggleDirectory,
                setSelectedImage,
                setSelectedFile
              )}
            {viewMode === 'compact' &&
              FileTreeRenderers.renderCompact(
                filteredFiles,
                0,
                selectedProject,
                expandedDirs,
                toggleDirectory,
                setSelectedImage,
                setSelectedFile
              )}
            {viewMode === 'detailed' &&
              FileTreeRenderers.renderDetailed(
                filteredFiles,
                0,
                selectedProject,
                expandedDirs,
                toggleDirectory,
                setSelectedImage,
                setSelectedFile,
                t
              )}
          </div>
        )}
      </ScrollArea>

      {/* Code Editor Modal */}
      {selectedFile && (
        <CodeEditor
          file={selectedFile}
          onClose={() => setSelectedFile(null)}
          projectPath={selectedFile.path}
        />
      )}

      {/* Image Viewer Modal */}
      {selectedImage && <ImageViewer file={selectedImage} onClose={() => setSelectedImage(null)} />}
    </div>
  );
};

export default FileTree;
