import { authenticatedFetch } from '../../../utils/api';

import type { ProjectViewModel } from '../../../../shared/models';
import type { TodoItem } from '@/components/TodoList';

type Project = Pick<ProjectViewModel, 'name'>;

/**
 * Common file handling utilities for tool inputs
 */

/** Edit tool input */
interface EditToolInput {
  file_path: string;
  old_string: string;
  new_string: string;
}

/** Write tool input */
interface WriteToolInput {
  file_path: string;
  content: string;
}

/** Generic parsed tool input */
interface ParsedToolInput {
  file_path?: string;
  old_string?: string;
  new_string?: string;
  content?: string;
  command?: string;
  description?: string;
  plan?: string;
  todos?: TodoItem[];
  [key: string]: unknown;
}

/** File open callback with diff info */
type FileOpenCallback = (
  filePath: string,
  diffInfo?: { old_string: string; new_string: string }
) => void;

/**
 * Create a file click handler for Edit tool
 */
export function createEditFileHandler(
  input: EditToolInput,
  onFileOpen: FileOpenCallback | undefined,
  selectedProject: Project | null
): (e?: React.MouseEvent) => Promise<void> {
  return async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (!onFileOpen) return;

    try {
      // Fetch the current file (after the edit)
      const response = await authenticatedFetch(
        `/api/read-file?project=${encodeURIComponent(selectedProject?.name || '')}&file=${encodeURIComponent(input.file_path)}`
      );
      const data = await response.json();

      if (!response.ok || data.error) {
        console.error('Failed to fetch file:', data.error);
        onFileOpen(input.file_path);
        return;
      }

      const currentContent = data.content || '';
      // Reverse apply the edit: replace new_string back to old_string to get the file BEFORE the edit
      const oldContent = currentContent.replace(input.new_string, input.old_string);

      // Pass the full file before and after the edit
      onFileOpen(input.file_path, {
        old_string: oldContent,
        new_string: currentContent,
      });
    } catch (error) {
      console.error('Error preparing diff:', error);
      onFileOpen(input.file_path);
    }
  };
}

/**
 * Create a file click handler for Write tool
 */
export function createWriteFileHandler(
  input: WriteToolInput,
  onFileOpen: FileOpenCallback | undefined,
  selectedProject: Project | null
): (e?: React.MouseEvent) => Promise<void> {
  return async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (!onFileOpen) return;

    try {
      // Fetch the written file from disk
      const response = await authenticatedFetch(
        `/api/read-file?project=${encodeURIComponent(selectedProject?.name || '')}&file=${encodeURIComponent(input.file_path)}`
      );
      const data = await response.json();

      const newContent = response.ok && !data.error ? data.content || '' : input.content || '';

      // New file: old_string is empty, new_string is the full file
      onFileOpen(input.file_path, {
        old_string: '',
        new_string: newContent,
      });
    } catch (error) {
      console.error('Error preparing diff:', error);
      // Fallback to tool input content
      onFileOpen(input.file_path, {
        old_string: '',
        new_string: input.content || '',
      });
    }
  };
}

/**
 * Parse tool input, handling both string and object formats
 */
export function parseToolInput(
  toolInput: string | Record<string, unknown>
): ParsedToolInput | null {
  try {
    if (typeof toolInput === 'string') {
      return JSON.parse(toolInput) as ParsedToolInput;
    }
    return toolInput as ParsedToolInput;
  } catch {
    return null;
  }
}
