import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { TodoItem } from '@/components/TodoList';
import type { ProjectViewModel } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';

type Project = Pick<ProjectViewModel, 'name'>;

const log = createLogger('FileHandlerUtils');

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
  extra?: UnknownRecord;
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
        log.error('failed to fetch file', { err: data.error });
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
      log.error('error preparing diff', { err: error });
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
      log.error('error preparing diff', { err: error });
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
export function parseToolInput(toolInput: unknown): ParsedToolInput | null {
  try {
    if (typeof toolInput === 'string') {
      return parseToolInput(JSON.parse(toolInput));
    }

    if (!isRecord(toolInput)) return null;

    const todosCandidate = toolInput.todos;
    const todos = Array.isArray(todosCandidate) ? (todosCandidate as TodoItem[]) : undefined;

    const knownKeys = new Set([
      'file_path',
      'old_string',
      'new_string',
      'content',
      'command',
      'description',
      'plan',
      'todos',
    ]);
    const extra: UnknownRecord = {};
    for (const [key, value] of Object.entries(toolInput)) {
      if (!knownKeys.has(key)) extra[key] = value;
    }

    return {
      file_path: typeof toolInput.file_path === 'string' ? toolInput.file_path : undefined,
      old_string: typeof toolInput.old_string === 'string' ? toolInput.old_string : undefined,
      new_string: typeof toolInput.new_string === 'string' ? toolInput.new_string : undefined,
      content: typeof toolInput.content === 'string' ? toolInput.content : undefined,
      command: typeof toolInput.command === 'string' ? toolInput.command : undefined,
      description: typeof toolInput.description === 'string' ? toolInput.description : undefined,
      plan: typeof toolInput.plan === 'string' ? toolInput.plan : undefined,
      todos,
      extra: Object.keys(extra).length > 0 ? extra : undefined,
    };
  } catch {
    return null;
  }
}
