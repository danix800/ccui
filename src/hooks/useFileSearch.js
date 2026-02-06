import { useState, useEffect } from 'react';

export function useFileSearch(files) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredFiles, setFilteredFiles] = useState([]);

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