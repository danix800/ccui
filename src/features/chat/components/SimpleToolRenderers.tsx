import React from 'react';

import MarkdownReaderButton from '@/components/shared/MarkdownReaderButton';
import TodoList from '@/components/TodoList';

/** Tool object interface for render functions */
interface ToolObject {
  name?: string;
  input?: {
    file_path?: string;
    filePath?: string;
    todos?: Array<{
      content: string;
      status: 'pending' | 'in_progress' | 'completed';
      activeForm?: string;
    }>;
  };
  output?: unknown;
  toolInput?: string;
}

/** Project selection interface */
interface SelectedProject {
  name: string;
  path?: string;
}

/** Translation function type */
type TranslationFunction = (key: string, options?: { [K in string]: unknown }) => string;

/** CreateDiff function type */
type CreateDiffFunction = (oldStr: string, newStr: string) => unknown;

/** OnFileOpen callback type */
type OnFileOpenCallback = (filePath: string, diffInfo?: unknown) => void;

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.webp',
  '.bmp',
  '.ico',
]);
const MAX_PREVIEW_LINES = 200;

function isImageFile(filePath: string): boolean {
  const ext = filePath.toLowerCase().match(/\.[^.]+$/)?.[0] ?? '';
  return IMAGE_EXTENSIONS.has(ext);
}

const FILE_ICON_PATH =
  'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253';

interface ReadToolCardProps {
  filePath: string;
  filename: string;
  content: string | null;
  autoExpandTools: boolean;
  onFileOpen?: OnFileOpenCallback;
  projectName: string;
}

// eslint-disable-next-line react-refresh/only-export-components
function ReadToolCard({
  filePath,
  filename,
  content,
  autoExpandTools,
  onFileOpen,
  projectName,
}: ReadToolCardProps): JSX.Element {
  const showToggle = content != null && content.length > 0 && !isImageFile(filePath);

  let displayContent = content ?? '';
  let truncated = false;
  if (showToggle) {
    const lines = displayContent.split('\n');
    if (lines.length > MAX_PREVIEW_LINES) {
      displayContent = lines.slice(0, MAX_PREVIEW_LINES).join('\n');
      truncated = true;
    }
  }

  if (!showToggle) {
    // No collapsible content — render a simple static row
    return (
      <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
        <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
          <svg
            className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={FILE_ICON_PATH} />
          </svg>
          <span className="font-medium">Read</span>
          <button
            onClick={() => onFileOpen && onFileOpen(filePath)}
            className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-mono transition-colors"
            title={filePath}
          >
            {filename}
          </button>
          <MarkdownReaderButton filePath={filePath} title={filename} projectName={projectName} />
        </div>
      </div>
    );
  }

  // Collapsible content — use <details>/<summary> so the entire row is clickable
  return (
    <details
      className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2 group/read-details"
      open={autoExpandTools}
    >
      <summary className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <svg
          className="w-3 h-3 text-gray-500 dark:text-gray-400 transition-transform duration-200 group-open/read-details:rotate-90"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
        <svg
          className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={FILE_ICON_PATH} />
        </svg>
        <span className="font-medium">Read</span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (onFileOpen) onFileOpen(filePath);
          }}
          className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-mono transition-colors"
          title={filePath}
        >
          {filename}
        </button>
        <MarkdownReaderButton filePath={filePath} title={filename} projectName={projectName} />
      </summary>
      <div className="mt-2">
        <pre className="text-xs font-mono bg-gray-100 dark:bg-gray-900 text-gray-800 dark:text-gray-200 rounded p-2 overflow-x-auto whitespace-pre">
          <code>{displayContent}</code>
        </pre>
        {truncated && <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">...</div>}
      </div>
    </details>
  );
}

/**
 * Render simple Read tool display
 * @param {Object} tool - Tool object with name, input, output
 * @param {any} createDiff - Diff creator (unused but passed)
 * @param {Function} onFileOpen - File open callback
 * @param {any} selectedProject - Selected project (unused but passed)
 * @param {Function} t - Translation function (optional)
 * @returns {JSX.Element} Rendered Read tool
 */
export function renderReadTool(
  tool: ToolObject,
  _createDiff?: CreateDiffFunction,
  onFileOpen?: OnFileOpenCallback,
  selectedProject?: SelectedProject | null,
  _t?: TranslationFunction,
  autoExpandTools?: boolean
): JSX.Element {
  const getReadFilePath = (value: ToolObject['input'] | null): string | null => {
    if (!value) return null;
    if (typeof value.file_path === 'string' && value.file_path) return value.file_path;
    if (typeof value.filePath === 'string' && value.filePath) return value.filePath;
    return null;
  };

  // Handle both formats: tool.input (parsed object) or tool.toolInput (JSON string)
  let input = null;

  if (tool.input) {
    // New format: input is already parsed
    input = tool.input;
  } else if (tool.toolInput) {
    // Old format: toolInput is a JSON string
    try {
      input = JSON.parse(tool.toolInput);
    } catch (_e) {
      // Parsing failed
    }
  }

  const output = tool.output as
    | { isError?: boolean; content?: string; rawContent?: string }
    | null
    | undefined;
  const fileContent = output?.content ?? output?.rawContent ?? null;

  const filePath = getReadFilePath(input);
  if (filePath) {
    const filename = filePath.split('/').pop() ?? filePath;
    return (
      <ReadToolCard
        filePath={filePath}
        filename={filename}
        content={fileContent}
        autoExpandTools={autoExpandTools ?? false}
        onFileOpen={onFileOpen}
        projectName={selectedProject?.name ?? ''}
      />
    );
  }

  // Fallback
  return (
    <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
      <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
        <svg
          className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={FILE_ICON_PATH} />
        </svg>
        <span className="font-medium">Read file</span>
      </div>
    </div>
  );
}

/**
 * Render TodoWrite tool display
 * @param {Object} tool - Tool object with name, input, output
 * @param {Function} t - Translation function (optional)
 * @returns {JSX.Element} Rendered TodoWrite tool
 */
export function renderTodoWriteTool(tool: ToolObject, _t?: TranslationFunction): JSX.Element {
  // Handle both old format (message.toolInput) and new format (tool.input)
  let todos = null;

  if (tool.input?.todos && Array.isArray(tool.input.todos)) {
    // New format: input is already parsed
    todos = tool.input.todos;
  } else if (tool.toolInput) {
    // Old format: toolInput is a JSON string
    try {
      const parsed = JSON.parse(tool.toolInput);
      if (parsed.todos && Array.isArray(parsed.todos)) {
        todos = parsed.todos;
      }
    } catch (_e) {
      // Parsing failed
    }
  }

  if (todos) {
    return (
      <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
        <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 mb-2">
          <svg
            className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
            />
          </svg>
          <span className="font-medium">Update todo list</span>
        </div>
        <TodoList todos={todos} />
      </div>
    );
  }

  // Fallback: no todos found
  return (
    <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
      <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
        <svg
          className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
          />
        </svg>
        <span className="font-medium">Update todo list</span>
      </div>
    </div>
  );
}

/**
 * Render TodoRead tool display
 * @param {Object} tool - Tool object with name, input, output (optional, for consistency)
 * @param {Function} t - Translation function (optional)
 * @returns {JSX.Element} Rendered TodoRead tool
 */
export function renderTodoReadTool(_tool?: ToolObject, _t?: TranslationFunction): JSX.Element {
  return (
    <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
      <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
        <svg
          className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
          />
        </svg>
        <span className="font-medium">Read todo list</span>
      </div>
    </div>
  );
}
