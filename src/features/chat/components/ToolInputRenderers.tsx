import React from 'react';

import CopyButton from '@/components/shared/CopyButton';
import MarkdownReaderButton from '@/components/shared/MarkdownReaderButton';
import TodoList from '@/components/TodoList';
import {
  createEditFileHandler,
  createWriteFileHandler,
  parseToolInput,
} from '@/features/chat/components/FileHandlerUtils';
import { RawParameterDisplay, MarkdownDisplay } from '@/features/chat/components/ParameterDisplay';
import {
  ToolInputCard,
  FileDisplayCard,
  DiffDisplay,
  ToolSummary,
  FileButton,
} from '@/features/chat/components/ToolInputCard';
import { authenticatedFetch } from '@/utils/api';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { ProjectViewModel } from '@shared/models';

type Project = Pick<ProjectViewModel, 'name' | 'path' | 'displayName'>;

/** Chat message with tool input */
interface ToolMessage {
  toolInput: string;
  toolName?: string;
}

/** Diff line for display */
interface DiffLine {
  type: 'added' | 'removed';
  content: string;
}

/**
 * Render Edit tool input with diff
 */
export function renderEditToolInput(
  message: ToolMessage,
  autoExpandTools: boolean,
  onFileOpen: (filePath: string, diffInfo?: DiffInfo) => void,
  selectedProject: Project | null,
  createDiff: (oldStr: string, newStr: string) => DiffLine[],
  showRawParameters: boolean,
  renderRawParameters?: () => React.ReactNode
): React.ReactNode {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.file_path || !input.old_string || !input.new_string) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  // After validation, input has all required fields - cast to EditToolInput
  const editInput = input as { file_path: string; old_string: string; new_string: string };
  const fileHandler = createEditFileHandler(editInput, onFileOpen, selectedProject);
  const diffLines = createDiff(editInput.old_string, editInput.new_string);

  const fetchFileContent = async (): Promise<string> => {
    const response = await authenticatedFetch(
      `/api/read-file?project=${encodeURIComponent(selectedProject?.name || '')}&file=${encodeURIComponent(editInput.file_path)}`
    );
    const data = await response.json();
    return data.content || '';
  };

  return (
    <ToolInputCard
      open={autoExpandTools}
      summary={
        <ToolSummary title="View edit diff for">
          <FileButton filePath={editInput.file_path} onClick={fileHandler} />
          <MarkdownReaderButton
            filePath={editInput.file_path}
            title={editInput.file_path.split('/').pop() ?? editInput.file_path}
            fetchContent={fetchFileContent}
          />
        </ToolSummary>
      }
    >
      <FileDisplayCard
        filePath={editInput.file_path}
        onFileClick={fileHandler}
        statusLabel="Diff"
        statusType="diff"
      >
        <DiffDisplay diffLines={diffLines} />
      </FileDisplayCard>
      <RawParameterDisplay toolInput={message.toolInput} show={showRawParameters} />
      {showRawParameters && renderRawParameters && renderRawParameters()}
    </ToolInputCard>
  );
}

/**
 * Render Write tool input
 */
export function renderWriteToolInput(
  message: ToolMessage,
  autoExpandTools: boolean,
  onFileOpen: (filePath: string, diffInfo?: DiffInfo) => void,
  selectedProject: Project | null,
  createDiff: (oldStr: string, newStr: string) => DiffLine[],
  showRawParameters: boolean,
  renderRawParameters?: () => React.ReactNode
): React.ReactNode {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.file_path || input.content === undefined) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  // After validation, input has all required fields - cast to WriteToolInput
  const writeInput = input as { file_path: string; content: string };
  const fileHandler = createWriteFileHandler(writeInput, onFileOpen, selectedProject);
  const diffLines = createDiff('', writeInput.content);

  return (
    <ToolInputCard
      open={autoExpandTools}
      summary={
        <ToolSummary icon="file" title="Creating new file:">
          <FileButton filePath={writeInput.file_path} onClick={fileHandler} />
          <MarkdownReaderButton
            filePath={writeInput.file_path}
            title={writeInput.file_path.split('/').pop() ?? writeInput.file_path}
            content={writeInput.content}
          />
        </ToolSummary>
      }
    >
      <FileDisplayCard
        filePath={writeInput.file_path}
        onFileClick={fileHandler}
        statusLabel="New File"
        statusType="new"
      >
        <DiffDisplay diffLines={diffLines} />
      </FileDisplayCard>
      <RawParameterDisplay toolInput={message.toolInput} show={showRawParameters} />
      {showRawParameters && renderRawParameters && renderRawParameters()}
    </ToolInputCard>
  );
}

/**
 * Render TodoWrite input
 */
export function renderTodoWriteInput(
  message: ToolMessage,
  autoExpandTools: boolean,
  showRawParameters: boolean,
  renderRawParameters?: () => React.ReactNode
): React.ReactNode {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.todos || !Array.isArray(input.todos)) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  return (
    <ToolInputCard
      open={autoExpandTools}
      summary={<ToolSummary icon="check" title="Updating Todo List" />}
      className="group/todo"
    >
      <TodoList todos={input.todos} />
      <RawParameterDisplay toolInput={message.toolInput} show={showRawParameters} />
      {showRawParameters && renderRawParameters && renderRawParameters()}
    </ToolInputCard>
  );
}

/**
 * Render Bash tool input
 */
export function renderBashToolInput(
  message: ToolMessage,
  autoExpandTools: boolean = false
): React.ReactNode {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.command) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  return (
    <div className="my-2">
      <div className="group relative bg-gray-900 dark:bg-gray-950 rounded-md px-3 py-2 font-mono text-sm overflow-hidden">
        <span className="text-green-400">$</span>
        <span className="text-gray-100 ml-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {input.command}
        </span>
        <CopyButton
          text={input.command}
          className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity"
        />
      </div>
      {input.description && (
        <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 italic ml-1">
          {input.description}
        </div>
      )}
    </div>
  );
}

/**
 * Render Read tool input
 */
export function renderReadToolInput(
  message: ToolMessage,
  onFileOpen?: (filePath: string) => void
): React.ReactNode {
  const input = parseToolInput(message.toolInput);
  const filePath =
    typeof input?.file_path === 'string'
      ? input.file_path
      : typeof (input as { filePath?: unknown })?.filePath === 'string'
        ? ((input as { filePath: string }).filePath as string)
        : undefined;
  if (!input || !filePath) {
    return renderGenericToolInput(message, false);
  }

  const filename = filePath.split('/').pop();

  return (
    <div className="mt-2 text-sm text-blue-700 dark:text-blue-300">
      Read{' '}
      <button
        onClick={() => onFileOpen && onFileOpen(filePath)}
        className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 underline font-mono"
      >
        {filename}
      </button>
    </div>
  );
}

/**
 * Render ExitPlanMode input
 */
export function renderExitPlanModeInput(
  message: ToolMessage,
  autoExpandTools: boolean
): React.ReactNode {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.plan) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  return (
    <details className="mt-2" open={autoExpandTools}>
      <summary className="text-sm text-blue-700 dark:text-blue-300 cursor-pointer hover:text-blue-800 dark:hover:text-blue-200 flex items-center gap-2">
        <svg
          className="w-4 h-4 transition-transform details-chevron"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        View implementation plan
      </summary>
      <div className="mt-3">
        <MarkdownDisplay content={input.plan} />
      </div>
    </details>
  );
}

/**
 * Render generic tool input
 */
export function renderGenericToolInput(
  message: ToolMessage,
  autoExpandTools: boolean
): React.ReactNode {
  // Try to pretty-print JSON for readability
  let displayInput = message.toolInput;
  try {
    const parsed = JSON.parse(message.toolInput);
    displayInput = JSON.stringify(parsed, null, 2);
  } catch {
    // Not valid JSON, use as-is
  }

  return (
    <ToolInputCard open={autoExpandTools} summary="View input parameters" className="group/params">
      <pre className="text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg whitespace-pre-wrap break-words overflow-hidden text-gray-700 dark:text-gray-300 font-mono">
        {displayInput}
      </pre>
    </ToolInputCard>
  );
}
