import React from 'react';
import CopyButton from '../../../components/shared/CopyButton';
import TodoList from '../../../components/TodoList';
import { ToolInputCard, FileDisplayCard, DiffDisplay, ToolSummary, FileButton } from './ToolInputCard';
import { RawParameterDisplay, MarkdownDisplay } from './ParameterDisplay';
import { createEditFileHandler, createWriteFileHandler, parseToolInput } from './FileHandlerUtils';
import type { Message, Project } from '../../../types/domain';

/**
 * Render Edit tool input with diff
 * @param {Object} message - Message object
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @param {Function} onFileOpen - File open callback
 * @param {Object} selectedProject - Selected project object
 * @param {Object} api - API object for making requests
 * @param {Function} createDiff - Create diff function
 * @param {boolean} showRawParameters - Whether to show raw parameters
 * @param {Function} renderRawParameters - Render raw parameters function
 * @returns {JSX.Element} Rendered Edit tool input
 */
export function renderEditToolInput(message, autoExpandTools, onFileOpen, selectedProject, createDiff, showRawParameters, renderRawParameters) {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.file_path || !input.old_string || !input.new_string) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  const fileHandler = createEditFileHandler(input, onFileOpen, selectedProject);
  const diffLines = createDiff(input.old_string, input.new_string);

  return (
    <ToolInputCard
      open={autoExpandTools}
      summary={
        <ToolSummary title="View edit diff for">
          <FileButton filePath={input.file_path} onClick={fileHandler} />
        </ToolSummary>
      }
    >
      <FileDisplayCard
        filePath={input.file_path}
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
 * @param {Object} message - Message object
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @param {Function} onFileOpen - File open callback
 * @param {Object} selectedProject - Selected project object
 * @param {Function} createDiff - Create diff function
 * @param {boolean} showRawParameters - Whether to show raw parameters
 * @param {Function} renderRawParameters - Render raw parameters function
 * @returns {JSX.Element} Rendered Write tool input
 */
export function renderWriteToolInput(message, autoExpandTools, onFileOpen, selectedProject, createDiff, showRawParameters, renderRawParameters) {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.file_path || input.content === undefined) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  const fileHandler = createWriteFileHandler(input, onFileOpen, selectedProject);
  const diffLines = createDiff('', input.content);

  return (
    <ToolInputCard
      open={autoExpandTools}
      summary={
        <ToolSummary icon="📄" title="Creating new file:">
          <FileButton filePath={input.file_path} onClick={fileHandler} />
        </ToolSummary>
      }
    >
      <FileDisplayCard
        filePath={input.file_path}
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
 * @param {Object} message - Message object
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @param {boolean} showRawParameters - Whether to show raw parameters
 * @param {Function} renderRawParameters - Render raw parameters function
 * @returns {JSX.Element} Rendered TodoWrite input
 */
export function renderTodoWriteInput(message, autoExpandTools, showRawParameters, renderRawParameters) {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.todos || !Array.isArray(input.todos)) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  return (
    <ToolInputCard
      open={autoExpandTools}
      summary={<ToolSummary icon="✓" title="Updating Todo List" />}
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
 * @param {Object} message - Message object
 * @returns {JSX.Element} Rendered Bash tool input
 */
export function renderBashToolInput(message) {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.command) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  return (
    <div className="my-2">
      <div className="group relative bg-gray-900 dark:bg-gray-950 rounded-md px-3 py-2 font-mono text-sm">
        <span className="text-green-400">$</span>
        <span className="text-gray-100 ml-2">{input.command}</span>
        <CopyButton
          text={input.command}
          className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity"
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
 * @param {Object} message - Message object
 * @param {Function} onFileOpen - File open callback
 * @returns {JSX.Element} Rendered Read tool input
 */
export function renderReadToolInput(message, onFileOpen) {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.file_path) {
    return renderGenericToolInput(message, false);
  }

  const filename = input.file_path.split('/').pop();

  return (
    <div className="mt-2 text-sm text-blue-700 dark:text-blue-300">
      Read{' '}
      <button
        onClick={() => onFileOpen && onFileOpen(input.file_path)}
        className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 underline font-mono"
      >
        {filename}
      </button>
    </div>
  );
}

/**
 * Render ExitPlanMode input
 * @param {Object} message - Message object
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @returns {JSX.Element} Rendered ExitPlanMode input
 */
export function renderExitPlanModeInput(message, autoExpandTools) {
  const input = parseToolInput(message.toolInput);
  if (!input || !input.plan) {
    return renderGenericToolInput(message, autoExpandTools);
  }

  return (
    <details className="mt-2" open={autoExpandTools}>
      <summary className="text-sm text-blue-700 dark:text-blue-300 cursor-pointer hover:text-blue-800 dark:hover:text-blue-200 flex items-center gap-2">
        <svg className="w-4 h-4 transition-transform details-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        📋 View implementation plan
      </summary>
      <div className="mt-3">
        <MarkdownDisplay content={input.plan} />
      </div>
    </details>
  );
}

/**
 * Render generic tool input
 * @param {Object} message - Message object
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @returns {JSX.Element} Rendered generic tool input
 */
export function renderGenericToolInput(message, autoExpandTools) {
  return (
    <ToolInputCard
      open={autoExpandTools}
      summary="View input parameters"
      className="group/params"
    >
      <pre className="text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg whitespace-pre-wrap break-words overflow-hidden text-gray-700 dark:text-gray-300 font-mono">
        {message.toolInput}
      </pre>
    </ToolInputCard>
  );
}