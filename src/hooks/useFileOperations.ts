/**
 * File operations hooks consolidation
 * Contains: useFileContent, useFileManagement, useFileSearch, useFileTreeData, useFileTreeViewMode, useFolderBrowser
 */

import { useState, useEffect, useCallback } from 'react';
import { api } from '../utils/api';
import { useTranslation } from 'react-i18next';

// ============================================================
// useFileContent
// ============================================================

/**
 * Hook for loading file content
 * Handles both diff content and loading from disk
 */
export function useFileContent(file, projectPath) {
  const [content, setContent] = useState<any>('');
  const [loading, setLoading] = useState<any>(true);

  // Load file content
  useEffect(() => {
    const loadFileContent = async () => {
      try {
        setLoading(true);

        // If we have diffInfo with both old and new content, we can show the diff directly
        // This handles both GitPanel (full content) and ChatInterface (full content from API)
        if (file.diffInfo && file.diffInfo.new_string !== undefined && file.diffInfo.old_string !== undefined) {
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
      } catch (error) {
        console.error('Error loading file:', error);
        setContent(`// Error loading file: ${error.message}\n// File: ${file.name}\n// Path: ${file.path}`);
      } finally {
        setLoading(false);
      }
    };

    loadFileContent();
  }, [file, projectPath]);

  return {
    content,
    setContent,
    loading
  };
}

// ============================================================
// useFileManagement
// ============================================================

/**
 * Hook to manage project file operations
 * Handles file list loading and flattening for file mentions
 */
export function useFileManagement(selectedProject, setFileList) {
  // Load file list when project changes
  useEffect(() => {
    if (selectedProject) {
      fetchProjectFiles();
    }
  }, [selectedProject]);

  const fetchProjectFiles = async () => {
    try {
      const response = await api.getFiles(selectedProject.name);
      if (response.ok) {
        const files = await response.json();
        // Flatten the file tree to get all file paths
        const flatFiles = flattenFileTree(files);
        setFileList(flatFiles);
      }
    } catch (error) {
      console.error('Error fetching files:', error);
    }
  };

  const flattenFileTree = (files, basePath = '') => {
    let result = [];
    for (const file of files) {
      const fullPath = basePath ? `${basePath}/${file.name}` : file.name;
      if (file.type === 'directory' && file.children) {
        result = result.concat(flattenFileTree(file.children, fullPath));
      } else if (file.type === 'file') {
        result.push({
          name: file.name,
          path: fullPath,
          relativePath: file.path
        });
      }
    }
    return result;
  };

  return {
    fetchProjectFiles,
    flattenFileTree
  };
}

// ============================================================
// useFileSearch
// ============================================================

/**
 * Hook for file search functionality
 * Handles filtering files based on search query
 */
export function useFileSearch(files) {
  const [searchQuery, setSearchQuery] = useState<any>('');
  const [filteredFiles, setFilteredFiles] = useState<any>([]);

  // Filter files based on search query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredFiles(files);
    } else {
      const filtered = filterFiles(files, searchQuery.toLowerCase());
      setFilteredFiles(filtered);
    }
  }, [files, searchQuery]);

  // Recursively filter files and directories based on search query
  const filterFiles = (items, query) => {
    return items.reduce((filtered, item) => {
      const matchesName = item.name.toLowerCase().includes(query);
      let filteredChildren = [];

      if (item.type === 'directory' && item.children) {
        filteredChildren = filterFiles(item.children, query);
      }

      // Include item if:
      // 1. It matches the search query, or
      // 2. It's a directory with matching children
      if (matchesName || filteredChildren.length > 0) {
        filtered.push({
          ...item,
          children: filteredChildren
        });
      }

      return filtered;
    }, []);
  };

  // Auto-expand directories that contain matches
  const expandMatchingDirectories = (items, setExpandedDirs) => {
    const expandMatches = (items) => {
      items.forEach(item => {
        if (item.type === 'directory' && item.children && item.children.length > 0) {
          setExpandedDirs(prev => new Set(prev.add(item.path)));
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
    expandMatchingDirectories
  };
}

// ============================================================
// useFileTreeData
// ============================================================

/**
 * Hook for managing file tree data
 * Handles fetching files and managing expanded directory state
 */
export function useFileTreeData(selectedProject) {
  const [files, setFiles] = useState<any>([]);
  const [loading, setLoading] = useState<any>(false);
  const [expandedDirs, setExpandedDirs] = useState<any>(new Set());

  useEffect(() => {
    if (selectedProject) {
      fetchFiles();
    }
  }, [selectedProject]);

  const fetchFiles = async () => {
    setLoading(true);
    try {
      const response = await api.getFiles(selectedProject.name);

      if (!response.ok) {
        const errorText = await response.text();
        console.error('File fetch failed:', response.status, errorText);
        setFiles([]);
        return;
      }

      const data = await response.json();
      setFiles(data);
    } catch (error) {
      console.error('Error fetching files:', error);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  };

  const toggleDirectory = (path) => {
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
    fetchFiles
  };
}

// ============================================================
// useFileTreeViewMode
// ============================================================

/**
 * Hook for managing file tree view mode
 * Handles view mode preference and localStorage persistence
 */
export function useFileTreeViewMode() {
  const [viewMode, setViewMode] = useState<any>('detailed'); // 'simple', 'detailed', 'compact'

  // Load view mode preference from localStorage
  useEffect(() => {
    const savedViewMode = localStorage.getItem('file-tree-view-mode');
    if (savedViewMode && ['simple', 'detailed', 'compact'].includes(savedViewMode)) {
      setViewMode(savedViewMode);
    }
  }, []);

  // Change view mode and save preference
  const changeViewMode = (mode) => {
    setViewMode(mode);
    localStorage.setItem('file-tree-view-mode', mode);
  };

  return {
    viewMode,
    changeViewMode
  };
}

// ============================================================
// useFolderBrowser
// ============================================================

/**
 * Hook for folder browser functionality
 * Handles folder navigation and creation in project wizard
 */
export const useFolderBrowser = () => {
  const { t } = useTranslation();
  const [showFolderBrowser, setShowFolderBrowser] = useState<any>(false);
  const [browserCurrentPath, setBrowserCurrentPath] = useState<any>('~');
  const [browserFolders, setBrowserFolders] = useState<any>([]);
  const [loadingFolders, setLoadingFolders] = useState<any>(false);
  const [showHiddenFolders, setShowHiddenFolders] = useState<any>(false);
  const [showNewFolderInput, setShowNewFolderInput] = useState<any>(false);
  const [newFolderName, setNewFolderName] = useState<any>('');
  const [creatingFolder, setCreatingFolder] = useState<any>(false);

  const openFolderBrowser = async () => {
    setShowFolderBrowser(true);
    await loadBrowserFolders('~');
  };

  const loadBrowserFolders = async (path) => {
    try {
      setLoadingFolders(true);
      const response = await api.browseFilesystem(path);
      const data = await response.json();
      setBrowserCurrentPath(data.path || path);
      setBrowserFolders(data.suggestions || []);
    } catch (error) {
      console.error('Error loading folders:', error);
    } finally {
      setLoadingFolders(false);
    }
  };

  const selectFolder = (folderPath, setWorkspacePath, setStep, advanceToConfirm = false) => {
    setWorkspacePath(folderPath);
    setShowFolderBrowser(false);
    if (advanceToConfirm) {
      setStep(3);
    }
  };

  const navigateToFolder = async (folderPath) => {
    await loadBrowserFolders(folderPath);
  };

  const createNewFolder = async (setError) => {
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    setError(null);
    try {
      const separator = browserCurrentPath.includes('\\') ? '\\' : '/';
      const folderPath = `${browserCurrentPath}${separator}${newFolderName.trim()}`;
      const response = await api.createFolder(folderPath);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || t('projectWizard.errors.failedToCreateFolder', 'Failed to create folder'));
      }
      setNewFolderName('');
      setShowNewFolderInput(false);
      await loadBrowserFolders(data.path || folderPath);
    } catch (error) {
      console.error('Error creating folder:', error);
      setError(error.message || t('projectWizard.errors.failedToCreateFolder', 'Failed to create folder'));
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
    createNewFolder
  };
};
