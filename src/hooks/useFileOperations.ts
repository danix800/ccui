/**
 * File operations hooks consolidation
 * Contains: useFileContent, useFileManagement, useFileSearch, useFileTreeData, useFileTreeViewMode, useFolderBrowser
 */

import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useFileOperations');

// ============================================================
// useFileContent
// ============================================================

interface FileWithDiff {
  diffInfo?: {
    new_string?: string;
    old_string?: string;
  };
  projectName: string;
  path: string;
  name: string;
}

/**
 * Hook for loading file content
 * Handles both diff content and loading from disk
 */
export function useFileContent(file: FileWithDiff | undefined | null, projectPath?: string) {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);

  // Load file content
  useEffect(() => {
    const loadFileContent = async () => {
      if (!file) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);

        // If we have diffInfo with both old and new content, we can show the diff directly
        // This handles both GitPanel (full content) and ChatInterface (full content from API)
        if (
          file.diffInfo &&
          file.diffInfo.new_string !== undefined &&
          file.diffInfo.old_string !== undefined
        ) {
          // Use the new_string as the content to display
          // The unifiedMergeView will compare it against old_string
          setContent(file.diffInfo.new_string);
          setLoading(false);
          return;
        }

        // Otherwise, load from disk
        const response = await api.readFile(file.projectName, file.path);

        if (!response.ok) {
          throw new Error(`Failed to load file: ${response.status} ${response.statusText}`);
        }

        const data = await response.json();
        setContent(data.content);
      } catch (_error: unknown) {
        log.error('Error loading file', { err: _error });
        const message = _error instanceof Error ? _error.message : 'Unknown error';
        setContent(
          `// Error loading file: ${message}\n// File: ${file.name}\n// Path: ${file.path}`
        );
      } finally {
        setLoading(false);
      }
    };

    loadFileContent();
  }, [file, projectPath]);

  return {
    content,
    setContent,
    loading,
  };
}

// ============================================================
// useFileManagement
// ============================================================

interface ProjectFile {
  name: string;
  type: 'file' | 'directory';
  path: string;
  children?: ProjectFile[];
}

interface FlatFile {
  name: string;
  path: string;
  relativePath: string;
}

import type { ProjectViewModel } from '@shared/models';

type Project = Pick<ProjectViewModel, 'name' | 'path'>;

function filterProjectFiles(items: ProjectFile[], query: string): ProjectFile[] {
  return items.reduce((filtered: ProjectFile[], item) => {
    const matchesName = item.name.toLowerCase().includes(query);
    let filteredChildren: ProjectFile[] = [];

    if (item.type === 'directory' && item.children) {
      filteredChildren = filterProjectFiles(item.children, query);
    }

    // Include item if:
    // 1. It matches the search query, or
    // 2. It's a directory with matching children
    if (matchesName || filteredChildren.length > 0) {
      filtered.push({
        ...item,
        children: filteredChildren,
      });
    }

    return filtered;
  }, []);
}

function flattenProjectFileTree(files: ProjectFile[], basePath = ''): FlatFile[] {
  let result: FlatFile[] = [];
  for (const file of files) {
    const fullPath = basePath ? `${basePath}/${file.name}` : file.name;
    if (file.type === 'directory' && file.children) {
      result = result.concat(flattenProjectFileTree(file.children, fullPath));
    } else if (file.type === 'file') {
      result.push({
        name: file.name,
        path: fullPath,
        relativePath: file.path,
      });
    }
  }
  return result;
}

/**
 * Hook to manage project file operations
 * Handles file list loading and flattening for file mentions
 */
export function useFileManagement(
  selectedProject: Project | null,
  setFileList: (files: FlatFile[]) => void
) {
  const fetchProjectFiles = useCallback(async () => {
    if (!selectedProject) return;

    try {
      const response = await api.getFiles(selectedProject.path);
      if (!response.ok) return;

      const files = await response.json();
      // Flatten the file tree to get all file paths
      const flatFiles = flattenProjectFileTree(files);
      setFileList(flatFiles);
    } catch (_error: unknown) {
      log.error('Error fetching files', { err: _error });
    }
  }, [selectedProject, setFileList]);

  // Load file list when project changes
  useEffect(() => {
    if (!selectedProject) return;
    void fetchProjectFiles();
  }, [selectedProject, fetchProjectFiles]);

  return {
    fetchProjectFiles,
    flattenFileTree: flattenProjectFileTree,
  };
}

// ============================================================
// useFileSearch
// ============================================================

/**
 * Hook for file search functionality
 * Handles filtering files based on search query
 */
export function useFileSearch(files: ProjectFile[]) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filteredFiles, setFilteredFiles] = useState<ProjectFile[]>([]);

  // Filter files based on search query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredFiles(files);
    } else {
      const filtered = filterProjectFiles(files, searchQuery.toLowerCase());
      setFilteredFiles(filtered);
    }
  }, [files, searchQuery]);

  // Auto-expand directories that contain matches
  const expandMatchingDirectories = (
    items: ProjectFile[],
    setExpandedDirs: React.Dispatch<React.SetStateAction<Set<string>>>
  ) => {
    const expandMatches = (items: ProjectFile[]) => {
      items.forEach((item) => {
        if (item.type === 'directory' && item.children && item.children.length > 0) {
          setExpandedDirs((prev) => new Set(prev.add(item.path)));
          expandMatches(item.children);
        }
      });
    };
    expandMatches(items);
  };

  return {
    searchQuery,
    setSearchQuery,
    filteredFiles,
    expandMatchingDirectories,
  };
}

// ============================================================
// useFileTreeData
// ============================================================

/**
 * Hook for managing file tree data
 * Handles fetching files and managing expanded directory state
 */
export function useFileTreeData(selectedProject: Project | null) {
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());

  const fetchFiles = useCallback(async () => {
    if (!selectedProject) return;

    setLoading(true);
    try {
      const response = await api.getFiles(selectedProject.path);

      if (!response.ok) {
        const errorText = await response.text();
        log.error('File fetch failed', { status: response.status, errorText });
        setFiles([]);
        return;
      }

      const data = await response.json();
      setFiles(data);
    } catch (_error: unknown) {
      log.error('Error fetching files', { err: _error });
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, [selectedProject]);

  useEffect(() => {
    void fetchFiles();
  }, [fetchFiles]);

  const toggleDirectory = (path: string) => {
    const newExpanded = new Set(expandedDirs);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpandedDirs(newExpanded);
  };

  return {
    files,
    loading,
    expandedDirs,
    setExpandedDirs,
    toggleDirectory,
    fetchFiles,
  };
}

// ============================================================
// useFileTreeViewMode
// ============================================================

type ViewMode = 'simple' | 'detailed' | 'compact';

/**
 * Hook for managing file tree view mode
 * Handles view mode preference and localStorage persistence
 */
export function useFileTreeViewMode() {
  const [viewMode, setViewMode] = useState<ViewMode>('detailed'); // 'simple', 'detailed', 'compact'

  // Load view mode preference from localStorage
  useEffect(() => {
    const savedViewMode = localStorage.getItem('file-tree-view-mode');
    if (savedViewMode && ['simple', 'detailed', 'compact'].includes(savedViewMode)) {
      setViewMode(savedViewMode as ViewMode);
    }
  }, []);

  // Change view mode and save preference
  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem('file-tree-view-mode', mode);
  };

  return {
    viewMode,
    changeViewMode,
  };
}

// ============================================================
// useFolderBrowser
// ============================================================

interface FolderSuggestion {
  path: string;
  name: string;
  isDirectory: boolean;
}

interface BrowserData {
  path: string;
  suggestions: FolderSuggestion[];
}

/**
 * Hook for folder browser functionality
 * Handles folder navigation and creation in project wizard
 */
export const useFolderBrowser = () => {
  const { t } = useTranslation();
  const [showFolderBrowser, setShowFolderBrowser] = useState<boolean>(false);
  const [browserCurrentPath, setBrowserCurrentPath] = useState<string>('~');
  const [browserFolders, setBrowserFolders] = useState<FolderSuggestion[]>([]);
  const [loadingFolders, setLoadingFolders] = useState<boolean>(false);
  const [showHiddenFolders, setShowHiddenFolders] = useState<boolean>(false);
  const [showNewFolderInput, setShowNewFolderInput] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [creatingFolder, setCreatingFolder] = useState<boolean>(false);

  const openFolderBrowser = async () => {
    setShowFolderBrowser(true);
    await loadBrowserFolders('~');
  };

  const loadBrowserFolders = async (path: string) => {
    try {
      setLoadingFolders(true);
      const response = await api.browseFilesystem(path);
      const data: BrowserData = await response.json();
      setBrowserCurrentPath(data.path || path);
      setBrowserFolders(data.suggestions || []);
    } catch (_error: unknown) {
      log.error('Error loading folders', { err: _error });
    } finally {
      setLoadingFolders(false);
    }
  };

  const selectFolder = (
    folderPath: string,
    setWorkspacePath: (path: string) => void,
    setStep: (step: number) => void,
    advanceToConfirm = false
  ) => {
    setWorkspacePath(folderPath);
    setShowFolderBrowser(false);
    if (advanceToConfirm) {
      setStep(3);
    }
  };

  const navigateToFolder = async (folderPath: string) => {
    await loadBrowserFolders(folderPath);
  };

  const createNewFolder = async (setError: (error: string | null) => void) => {
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    setError(null);
    try {
      const separator = browserCurrentPath.includes('\\') ? '\\' : '/';
      const folderPath = `${browserCurrentPath}${separator}${newFolderName.trim()}`;
      const response = await api.createFolder(folderPath);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.error || t('projectWizard.errors.failedToCreateFolder', 'Failed to create folder')
        );
      }
      setNewFolderName('');
      setShowNewFolderInput(false);
      await loadBrowserFolders(data.path || folderPath);
    } catch (_error: unknown) {
      log.error('Error creating folder', { err: _error });
      const message =
        _error instanceof Error
          ? _error.message
          : t('projectWizard.errors.failedToCreateFolder', 'Failed to create folder');
      setError(message);
    } finally {
      setCreatingFolder(false);
    }
  };

  return {
    showFolderBrowser,
    setShowFolderBrowser,
    browserCurrentPath,
    browserFolders,
    loadingFolders,
    showHiddenFolders,
    setShowHiddenFolders,
    showNewFolderInput,
    setShowNewFolderInput,
    newFolderName,
    setNewFolderName,
    creatingFolder,
    openFolderBrowser,
    selectFolder,
    navigateToFolder,
    createNewFolder,
  };
};
