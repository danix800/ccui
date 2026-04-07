import React from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import TodoList from '@/components/TodoList';
import ToolResultCard, {
  SuccessIcon,
  FileIcon,
  QuestionIcon,
  FileButton,
} from '@/features/chat/components/ToolResultCard';
import { DetailsCollapsible } from '@/features/shared';
import { createLogger } from '@/utils/logger';

import type { ProjectViewModel } from '@shared/models';

const log = createLogger('ToolResultRenderers');

type Project = Pick<ProjectViewModel, 'name' | 'path' | 'displayName'>;

/** Tool message with result */
interface ToolResultMessage {
  toolResult: {
    toolUseResult?: {
      filenames?: string[];
      numFiles?: number;
    };
  };
}

/** File open callback type */
type FileOpenCallback = (
  filePath: string,
  diffInfo?: { old_string: string; new_string: string }
) => void;

/** Authenticated fetch function type */
type AuthenticatedFetch = (url: string, options?: RequestInit) => Promise<Response>;

/**
 * Render TODO result content
 */
export function renderTodoResult(content: string): React.ReactNode {
  try {
    // Try to parse if it looks like todo JSON data
    let todos = null;
    if (content.startsWith('[')) {
      todos = JSON.parse(content);
    } else if (content.includes('Todos have been modified successfully')) {
      // For TodoWrite success messages, we don't have the data in the result
      return (
        <ToolResultCard
          title="Todo list has been updated successfully"
          variant="success"
          icon={<SuccessIcon />}
        >
          <span className="text-sm text-green-700 dark:text-green-300">Task list updated</span>
        </ToolResultCard>
      );
    }

    if (todos && Array.isArray(todos)) {
      return (
        <ToolResultCard title="Current Todo List" variant="info">
          <TodoList todos={todos} isResult={true} />
        </ToolResultCard>
      );
    }
  } catch (_error) {
    // Fall through to regular handling
  }
  return null;
}

/**
 * Render exit plan mode result
 */
export function renderExitPlanModeResult(content: string): React.ReactNode {
  try {
    // The content should be JSON with a "plan" field
    const parsed = JSON.parse(content);
    if (parsed.plan) {
      // Replace escaped newlines with actual newlines
      const planContent = parsed.plan.replace(/\\n/g, '\n');
      return (
        <ToolResultCard title="Implementation Plan" variant="info">
          <div className="prose prose-sm max-w-none dark:prose-invert">
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
              {planContent}
            </ReactMarkdown>
          </div>
        </ToolResultCard>
      );
    }
  } catch (_error) {
    // Fall through to regular handling
  }
  return null;
}

/**
 * Render search tool result (Grep/Glob)
 */
export function renderSearchResult(
  message: ToolResultMessage,
  onFileOpen?: FileOpenCallback
): React.ReactNode {
  const toolData = message.toolResult.toolUseResult;

  // Handle files_with_matches mode or any tool result with filenames array
  if (toolData?.filenames && Array.isArray(toolData.filenames) && toolData.filenames.length > 0) {
    return (
      <ToolResultCard
        title={`Found ${toolData.numFiles || toolData.filenames.length} ${toolData.numFiles === 1 || toolData.filenames.length === 1 ? 'file' : 'files'}`}
        variant="success"
        icon={<FileIcon />}
      >
        <div className="space-y-1 max-h-96 overflow-y-auto">
          {toolData.filenames.map((filePath: string, index: number) => {
            const fileName = filePath.split('/').pop();
            const dirPath = filePath.substring(0, filePath.lastIndexOf('/'));

            return (
              <div
                key={index}
                onClick={() => {
                  if (onFileOpen) {
                    onFileOpen(filePath);
                  }
                }}
                className="group flex items-center gap-2 px-2 py-1.5 rounded hover:bg-green-100/50 dark:hover:bg-green-800/20 cursor-pointer transition-colors"
              >
                <FileIcon className="flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-sm font-medium text-green-800 dark:text-green-200 truncate group-hover:text-green-900 dark:group-hover:text-green-100">
                    {fileName}
                  </div>
                  <div className="font-mono text-xs text-green-600/70 dark:text-green-400/70 truncate">
                    {dirPath}
                  </div>
                </div>
                <svg
                  className="w-4 h-4 text-green-600 dark:text-green-400 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </div>
            );
          })}
        </div>
      </ToolResultCard>
    );
  }
  return null;
}

/** Interactive prompt option */
interface PromptOption {
  number: string;
  text: string;
}

/**
 * Render interactive prompt result
 */
export function renderInteractivePromptResult(content: string): React.ReactNode {
  const lines = content.split('\n');
  const promptIndex = lines.findIndex((line) => line.includes('Do you want to proceed?'));
  const beforePrompt = lines.slice(0, promptIndex).join('\n');
  const promptLines = lines.slice(promptIndex);

  // Extract the question and options
  const questionLine = promptLines.find((line) => line.includes('Do you want to proceed?')) || '';
  const options: PromptOption[] = [];

  // Parse numbered options (1. Yes, 2. No, etc.)
  promptLines.forEach((line) => {
    const optionMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (optionMatch) {
      options.push({
        number: optionMatch[1],
        text: optionMatch[2].trim(),
      });
    }
  });

  // Find which option was selected (usually indicated by "> 1" or similar)
  const selectedMatch = content.match(/>\s*(\d+)/);
  const selectedOption = selectedMatch ? selectedMatch[1] : null;

  return (
    <div className="space-y-3">
      {beforePrompt && (
        <div className="bg-gray-900 dark:bg-gray-950 text-gray-100 rounded-lg p-3 font-mono text-xs overflow-x-auto">
          <pre className="whitespace-pre-wrap break-words">{beforePrompt}</pre>
        </div>
      )}
      <ToolResultCard
        variant="warning"
        icon={
          <div className="w-8 h-8 bg-amber-500 rounded-full flex items-center justify-center">
            <QuestionIcon />
          </div>
        }
      >
        <h4 className="font-semibold text-amber-900 dark:text-amber-100 text-base mb-2">
          Interactive Prompt
        </h4>
        <p className="text-sm text-amber-800 dark:text-amber-200 mb-4">{questionLine}</p>

        {/* Option buttons */}
        <div className="space-y-2 mb-4">
          {options.map((option) => (
            <button
              key={option.number}
              className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-all ${
                selectedOption === option.number
                  ? 'bg-amber-600 dark:bg-amber-700 text-white border-amber-600 dark:border-amber-700 shadow-md'
                  : 'bg-white dark:bg-gray-800 text-amber-900 dark:text-amber-100 border-amber-300 dark:border-amber-700 hover:border-amber-400 dark:hover:border-amber-600 hover:shadow-sm'
              } ${selectedOption ? 'cursor-default' : 'cursor-not-allowed opacity-75'}`}
              disabled
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                    selectedOption === option.number
                      ? 'bg-white/20'
                      : 'bg-amber-100 dark:bg-amber-800/50'
                  }`}
                >
                  {option.number}
                </span>
                <span className="text-sm sm:text-base font-medium flex-1">{option.text}</span>
                {selectedOption === option.number && (
                  <svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                )}
              </div>
            </button>
          ))}
        </div>

        {selectedOption && (
          <div className="bg-amber-100 dark:bg-amber-800/30 rounded-lg p-3">
            <p className="text-amber-900 dark:text-amber-100 text-sm font-medium mb-1">
              Claude selected option {selectedOption}
            </p>
            <p className="text-amber-800 dark:text-amber-200 text-xs">
              In the CLI, you would select this option interactively using arrow keys or by typing
              the number.
            </p>
          </div>
        )}
      </ToolResultCard>
    </div>
  );
}

/**
 * Render file edit result
 */
export function renderFileEditResult(
  fileEditMatch: RegExpMatchArray,
  onFileOpen: FileOpenCallback | undefined,
  selectedProject: Project | null,
  authenticatedFetch: AuthenticatedFetch
): React.ReactNode {
  const handleFileClick = async (): Promise<void> => {
    if (!onFileOpen) return;

    // Fetch FULL file content with diff from git
    try {
      const response = await authenticatedFetch(
        `/api/git/file-with-diff?project=${encodeURIComponent(selectedProject?.name || '')}&file=${encodeURIComponent(fileEditMatch[1])}`
      );
      const data = await response.json();

      if (!data.error && data.oldContent !== undefined && data.currentContent !== undefined) {
        onFileOpen(fileEditMatch[1], {
          old_string: data.oldContent || '',
          new_string: data.currentContent || '',
        });
      } else {
        onFileOpen(fileEditMatch[1]);
      }
    } catch (_error) {
      log.error('error fetching file diff', { err: _error });
      onFileOpen(fileEditMatch[1]);
    }
  };

  return (
    <ToolResultCard title="File updated successfully" variant="success" icon={<SuccessIcon />}>
      <FileButton filePath={fileEditMatch[1]} onClick={handleFileClick} />
    </ToolResultCard>
  );
}

/**
 * Render file create result
 */
export function renderFileCreateResult(
  fileCreateMatch: RegExpMatchArray,
  onFileOpen: FileOpenCallback | undefined,
  selectedProject: Project | null,
  authenticatedFetch: AuthenticatedFetch
): React.ReactNode {
  const handleFileClick = async (): Promise<void> => {
    if (!onFileOpen) return;

    // Fetch FULL file content with diff from git
    try {
      const response = await authenticatedFetch(
        `/api/git/file-with-diff?project=${encodeURIComponent(selectedProject?.name || '')}&file=${encodeURIComponent(fileCreateMatch[1])}`
      );
      const data = await response.json();

      if (!data.error && data.oldContent !== undefined && data.currentContent !== undefined) {
        onFileOpen(fileCreateMatch[1], {
          old_string: data.oldContent || '',
          new_string: data.currentContent || '',
        });
      } else {
        onFileOpen(fileCreateMatch[1]);
      }
    } catch (_error) {
      log.error('error fetching file diff', { err: _error });
      onFileOpen(fileCreateMatch[1]);
    }
  };

  return (
    <ToolResultCard title="File created successfully" variant="success" icon={<SuccessIcon />}>
      <FileButton filePath={fileCreateMatch[1]} onClick={handleFileClick} />
    </ToolResultCard>
  );
}

/**
 * Render Write tool result
 */
export function renderWriteToolResult(): React.ReactNode {
  return (
    <div className="text-green-700 dark:text-green-300">
      <div className="flex items-center gap-2">
        <SuccessIcon />
        <span className="font-medium">File written successfully</span>
      </div>
      <p className="text-xs mt-1 text-green-600 dark:text-green-400">
        The file content is displayed in the diff view above
      </p>
    </div>
  );
}

/**
 * Render Read tool result
 */
export function renderReadToolResult(content: string, autoExpandTools: boolean): React.ReactNode {
  return (
    <DetailsCollapsible title="View file content" isOpen={autoExpandTools}>
      <div className="bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
        <div className="text-xs font-mono p-3 whitespace-pre-wrap break-words overflow-hidden">
          {content}
        </div>
      </div>
    </DetailsCollapsible>
  );
}

/**
 * Render long content with collapsible view
 */
export function renderLongContent(content: string, autoExpandTools: boolean): React.ReactNode {
  return (
    <DetailsCollapsible
      title={`View full output (${content.length} chars)`}
      isOpen={autoExpandTools}
      useMarkdown={true}
      content={content}
    />
  );
}
