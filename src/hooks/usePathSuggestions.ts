import { useState, useEffect } from 'react';

import { api } from '../utils/api';

interface UsePathSuggestionsReturn {
  pathSuggestions: any;
  showPathDropdown: any;
  setShowPathDropdown: any;
  selectPathSuggestion: any;
}

export const usePathSuggestions = (workspacePath: string): UsePathSuggestionsReturn => {
  const [pathSuggestions, setPathSuggestions] = useState<any>([]);
  const [showPathDropdown, setShowPathDropdown] = useState<any>(false);

  // Load path suggestions
  useEffect(() => {
    if (workspacePath.length > 2) {
      loadPathSuggestions(workspacePath);
    } else {
      setPathSuggestions([]);
      setShowPathDropdown(false);
    }
  }, [workspacePath]);

  const loadPathSuggestions = async (inputPath: string): Promise<void> => {
    try {
      // Extract the directory to browse (parent of input)
      const lastSlash = inputPath.lastIndexOf('/');
      const dirPath = lastSlash > 0 ? inputPath.substring(0, lastSlash) : '~';

      const response = await api.browseFilesystem(dirPath);
      const data = await response.json();

      if (data.suggestions) {
        // Filter suggestions based on the input, excluding exact match
        const filtered = data.suggestions.filter(
          (s: any) =>
            s.path.toLowerCase().startsWith(inputPath.toLowerCase()) &&
            s.path.toLowerCase() !== inputPath.toLowerCase()
        );
        setPathSuggestions(filtered.slice(0, 5));
        setShowPathDropdown(filtered.length > 0);
      }
    } catch (error) {
      console.error('Error loading path suggestions:', error);
    }
  };

  const selectPathSuggestion = (
    suggestion: any,
    setWorkspacePath: (path: string) => void
  ): void => {
    setWorkspacePath(suggestion.path);
    setShowPathDropdown(false);
  };

  return {
    pathSuggestions,
    showPathDropdown,
    setShowPathDropdown,
    selectPathSuggestion,
  };
};
