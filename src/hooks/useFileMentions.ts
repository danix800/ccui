import { useState, useEffect, useMemo } from 'react';

import type { Dispatch, SetStateAction } from 'react';

interface FileItem {
  name: string;
  path: string;
}

interface UseFileMentionsReturn {
  // State
  showFileDropdown: boolean;
  fileList: FileItem[];
  fileMentions: string[];
  filteredFiles: FileItem[];
  selectedFileIndex: number;
  atSymbolPosition: number;

  // Computed values
  activeFileMentions: string[];
  sortedFileMentions: string[];
  fileMentionRegex: RegExp | null;
  fileMentionSet: Set<string>;

  // Setters
  setShowFileDropdown: Dispatch<SetStateAction<boolean>>;
  setFileList: Dispatch<SetStateAction<FileItem[]>>;
  setFileMentions: Dispatch<SetStateAction<string[]>>;
  setFilteredFiles: Dispatch<SetStateAction<FileItem[]>>;
  setSelectedFileIndex: Dispatch<SetStateAction<number>>;
  setAtSymbolPosition: Dispatch<SetStateAction<number>>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Custom hook for managing file mentions functionality
 * Handles @-symbol detection, file filtering, and mention highlighting
 */
export function useFileMentions(input: string, cursorPosition: number): UseFileMentionsReturn {
  const [showFileDropdown, setShowFileDropdown] = useState<boolean>(false);
  const [fileList, setFileList] = useState<FileItem[]>([]);
  const [fileMentions, setFileMentions] = useState<string[]>([]);
  const [filteredFiles, setFilteredFiles] = useState<FileItem[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState<number>(-1);
  const [atSymbolPosition, setAtSymbolPosition] = useState<number>(-1);

  // Handle @ symbol detection and file filtering
  useEffect(() => {
    const textBeforeCursor = input.slice(0, cursorPosition);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');

    if (lastAtIndex !== -1) {
      const textAfterAt = textBeforeCursor.slice(lastAtIndex + 1);
      // Check if there's a space after the @ symbol (which would end the file reference)
      if (!textAfterAt.includes(' ')) {
        setAtSymbolPosition(lastAtIndex);
        setShowFileDropdown(true);

        // Filter files based on the text after @
        const filtered = fileList
          .filter(
            (file) =>
              file.name.toLowerCase().includes(textAfterAt.toLowerCase()) ||
              file.path.toLowerCase().includes(textAfterAt.toLowerCase())
          )
          .slice(0, 10); // Limit to 10 results

        setFilteredFiles(filtered);
        setSelectedFileIndex(-1);
      } else {
        setShowFileDropdown(false);
        setAtSymbolPosition(-1);
      }
    } else {
      setShowFileDropdown(false);
      setAtSymbolPosition(-1);
    }
  }, [input, cursorPosition, fileList]);

  const activeFileMentions = useMemo<string[]>(() => {
    if (!input || fileMentions.length === 0) return [];
    return fileMentions.filter((path) => input.includes(path));
  }, [fileMentions, input]);

  const sortedFileMentions = useMemo<string[]>(() => {
    if (activeFileMentions.length === 0) return [];
    const unique = Array.from(new Set(activeFileMentions));
    return unique.sort((a, b) => b.length - a.length);
  }, [activeFileMentions]);

  const fileMentionRegex = useMemo<RegExp | null>(() => {
    if (sortedFileMentions.length === 0) return null;
    const pattern = sortedFileMentions
      .map((p) => escapeRegExp(p) + '(?::\\d+(?:-\\d+)?)?')
      .join('|');
    return new RegExp(`(${pattern})`, 'g');
  }, [sortedFileMentions]);

  const fileMentionSet = useMemo<Set<string>>(
    () => new Set(sortedFileMentions),
    [sortedFileMentions]
  );

  return {
    // State
    showFileDropdown,
    fileList,
    fileMentions,
    filteredFiles,
    selectedFileIndex,
    atSymbolPosition,

    // Computed values
    activeFileMentions,
    sortedFileMentions,
    fileMentionRegex,
    fileMentionSet,

    // Setters
    setShowFileDropdown,
    setFileList,
    setFileMentions,
    setFilteredFiles,
    setSelectedFileIndex,
    setAtSymbolPosition,
  };
}
