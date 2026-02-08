import React from 'react';
import TodoList from '../../../components/TodoList';
import type { Message } from '../../../types/domain';

/**
 * Render simple Read tool display
 * @param {Object} tool - Tool object with name, input, output
 * @param {any} createDiff - Diff creator (unused but passed)
 * @param {Function} onFileOpen - File open callback
 * @param {any} selectedProject - Selected project (unused but passed)
 * @param {Function} t - Translation function (optional)
 * @returns {JSX.Element} Rendered Read tool
 */
export function renderReadTool(tool, createDiff?, onFileOpen?, selectedProject?, t?) {
  // Handle both formats: tool.input (parsed object) or tool.toolInput (JSON string)
  let input = null;

  if (tool.input?.file_path) {
    // New format: input is already parsed
    input = tool.input;
  } else if (tool.toolInput) {
    // Old format: toolInput is a JSON string
    try {
      input = JSON.parse(tool.toolInput);
    } catch (e) {
      // Parsing failed
    }
  }

  if (input?.file_path) {
    const filename = input.file_path.split('/').pop();
    return (
      <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
        <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
          <svg className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
          <span className="font-medium">Read</span>
          <button
            onClick={() => onFileOpen && onFileOpen(input.file_path)}
            className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-mono transition-colors"
          >
            {filename}
          </button>
        </div>
      </div>
    );
  }

  // Fallback
  return (
    <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
      <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
        <svg className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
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
export function renderTodoWriteTool(tool, t?) {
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
    } catch (e) {
      // Parsing failed
    }
  }

  if (todos) {
    return (
      <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
        <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 mb-2">
          <svg className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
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
        <svg className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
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
export function renderTodoReadTool(tool?, t?) {
  return (
    <div className="bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-gray-400 dark:border-gray-500 pl-3 py-2 my-2">
      <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
        <svg className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
        <span className="font-medium">Read todo list</span>
      </div>
    </div>
  );
}