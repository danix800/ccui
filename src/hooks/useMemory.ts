import { useCallback, useEffect, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useMemory');

export interface MemoryFile {
  name: string;
  content: string;
}

interface UseMemoryReturn {
  files: MemoryFile[];
  selectedFile: MemoryFile | null;
  isLoading: boolean;
  selectFile: (name: string) => void;
  refresh: () => Promise<void>;
}

export function useMemory(projectName: string | undefined): UseMemoryReturn {
  const [files, setFiles] = useState<MemoryFile[]>([]);
  const [selectedFile, setSelectedFile] = useState<MemoryFile | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const fetchMemoryFiles = useCallback(async () => {
    if (!projectName) return;
    setIsLoading(true);
    try {
      const res = await authenticatedFetch(`/api/projects/${projectName}/memory`);
      const data = await res.json();
      if (data.success) {
        setFiles(data.files);
        // Auto-select MEMORY.md if available and nothing is selected
        if (data.files.length > 0) {
          setSelectedFile((prev) => {
            if (prev && data.files.some((f: MemoryFile) => f.name === prev.name)) {
              // Keep current selection but update content
              return data.files.find((f: MemoryFile) => f.name === prev.name) ?? null;
            }
            return data.files[0];
          });
        } else {
          setSelectedFile(null);
        }
      }
    } catch (error) {
      log.error('Failed to fetch memory files', { err: error });
    } finally {
      setIsLoading(false);
    }
  }, [projectName]);

  const selectFile = useCallback(
    (name: string) => {
      const file = files.find((f) => f.name === name);
      if (file) setSelectedFile(file);
    },
    [files]
  );

  useEffect(() => {
    fetchMemoryFiles();
  }, [fetchMemoryFiles]);

  return {
    files,
    selectedFile,
    isLoading,
    selectFile,
    refresh: fetchMemoryFiles,
  };
}
