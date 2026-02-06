import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import TodoList from '../TodoList';
import { markdownComponents } from '../../utils/markdownComponents.jsx';

/**
 * Render TODO result content
 * @param {string} content - Tool result content
 * @returns {JSX.Element|null} Rendered TODO result or null
 */
export function renderTodoResult(content) {
  try {
    // Try to parse if it looks like todo JSON data
    let todos = null;
    if (content.startsWith('[')) {
      todos = JSON.parse(content);
    } else if (content.includes('Todos have been modified successfully')) {
      // For TodoWrite success messages, we don't have the data in the result
      return (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="font-medium">Todo list has been updated successfully</span>
          </div>
        </div>
      );
    }

    if (todos && Array.isArray(todos)) {
      return (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <span className="font-medium">Current Todo List</span>
          </div>
          <TodoList todos={todos} isResult={true} />
        </div>
      );
    }
  } catch (e) {
    // Fall through to regular handling
  }
  return null;
}

/**
 * Render exit plan mode result
 * @param {string} content - Tool result content
 * @returns {JSX.Element|null} Rendered exit plan mode result or null
 */
export function renderExitPlanModeResult(content) {
  try {
    // The content should be JSON with a "plan" field
    const parsed = JSON.parse(content);
    if (parsed.plan) {
      // Replace escaped newlines with actual newlines
      const planContent = parsed.plan.replace(/\\n/g, '\n');
      return (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <span className="font-medium">Implementation Plan</span>
          </div>
          <ReactMarkdown
            className="prose prose-sm max-w-none dark:prose-invert"
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeKatex]}
          >
            {planContent}
          </ReactMarkdown>
        </div>
      );
    }
  } catch (e) {
    // Fall through to regular handling
  }
  return null;
}

/**
 * Render search tool result (Grep/Glob)
 * @param {Object} message - Message object containing tool result
 * @param {Function} onFileOpen - File open callback
 * @returns {JSX.Element|null} Rendered search result or null
 */
export function renderSearchResult(message, onFileOpen) {
  const toolData = message.toolResult.toolUseResult;

  // Handle files_with_matches mode or any tool result with filenames array
  if (toolData.filenames && Array.isArray(toolData.filenames) && toolData.filenames.length > 0) {
    return (
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="font-medium">
            Found {toolData.numFiles || toolData.filenames.length} {(toolData.numFiles === 1 || toolData.filenames.length === 1) ? 'file' : 'files'}
          </span>
        </div>
        <div className="space-y-1 max-h-96 overflow-y-auto">
          {toolData.filenames.map((filePath, index) => {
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
                <svg className="w-4 h-4 text-green-600 dark:text-green-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-sm font-medium text-green-800 dark:text-green-200 truncate group-hover:text-green-900 dark:group-hover:text-green-100">
                    {fileName}
                  </div>
                  <div className="font-mono text-xs text-green-600/70 dark:text-green-400/70 truncate">
                    {dirPath}
                  </div>
                </div>
                <svg className="w-4 h-4 text-green-600 dark:text-green-400 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  return null;
}

/**
 * Render interactive prompt result
 * @param {string} content - Tool result content
 * @returns {JSX.Element} Rendered interactive prompt result
 */
export function renderInteractivePromptResult(content) {
  const lines = content.split('\n');
  const promptIndex = lines.findIndex(line => line.includes('Do you want to proceed?'));
  const beforePrompt = lines.slice(0, promptIndex).join('\n');
  const promptLines = lines.slice(promptIndex);

  // Extract the question and options
  const questionLine = promptLines.find(line => line.includes('Do you want to proceed?')) || '';
  const options = [];

  // Parse numbered options (1. Yes, 2. No, etc.)
  promptLines.forEach(line => {
    const optionMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (optionMatch) {
      options.push({
        number: optionMatch[1],
        text: optionMatch[2].trim()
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
      <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 bg-amber-500 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="flex-1">
            <h4 className="font-semibold text-amber-900 dark:text-amber-100 text-base mb-2">
              Interactive Prompt
            </h4>
            <p className="text-sm text-amber-800 dark:text-amber-200 mb-4">
              {questionLine}
            </p>

            {/* Option buttons */}
            <div className="space-y-2 mb-4">
              {options.map((option) => (
                <button
                  key={option.number}
                  className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-all ${
                    selectedOption === option.number
                      ? 'bg-amber-600 dark:bg-amber-700 text-white border-amber-600 dark:border-amber-700 shadow-md'
                      : 'bg-white dark:bg-gray-800 text-amber-900 dark:text-amber-100 border-amber-300 dark:border-amber-700 hover:border-amber-400 dark:hover:border-amber-600 hover:shadow-sm'
                  } ${
                    selectedOption ? 'cursor-default' : 'cursor-not-allowed opacity-75'
                  }`}
                  disabled
                >
                  <div className="flex items-center gap-3">
                    <span className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                      selectedOption === option.number
                        ? 'bg-white/20'
                        : 'bg-amber-100 dark:bg-amber-800/50'
                    }`}>
                      {option.number}
                    </span>
                    <span className="text-sm sm:text-base font-medium flex-1">
                      {option.text}
                    </span>
                    {selectedOption === option.number && (
                      <svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {selectedOption && (
              <div className="bg-amber-100 dark:bg-amber-800/30 rounded-lg p-3">
                <p className="text-amber-900 dark:text-amber-100 text-sm font-medium mb-1">
                  ✓ Claude selected option {selectedOption}
                </p>
                <p className="text-amber-800 dark:text-amber-200 text-xs">
                  In the CLI, you would select this option interactively using arrow keys or by typing the number.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Missing import for authenticatedFetch - need to add this parameter
// This will be passed from MessageComponent
export function renderFileEditResult(fileEditMatch, onFileOpen, selectedProject, authenticatedFetch) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className="font-medium">File updated successfully</span>
      </div>
      <button
        onClick={async () => {
          if (!onFileOpen) return;

          // Fetch FULL file content with diff from git
          try {
            const response = await authenticatedFetch(`/api/git/file-with-diff?project=${encodeURIComponent(selectedProject?.name)}&file=${encodeURIComponent(fileEditMatch[1])}`);
            const data = await response.json();

            if (!data.error && data.oldContent !== undefined && data.currentContent !== undefined) {
              onFileOpen(fileEditMatch[1], {
                old_string: data.oldContent || '',
                new_string: data.currentContent || ''
              });
            } else {
              onFileOpen(fileEditMatch[1]);
            }
          } catch (error) {
            console.error('Error fetching file diff:', error);
            onFileOpen(fileEditMatch[1]);
          }
        }}
        className="text-xs font-mono bg-green-100 dark:bg-green-800/30 px-2 py-1 rounded text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 underline cursor-pointer"
      >
        {fileEditMatch[1]}
      </button>
    </div>
  );
}

/**
 * Render file create result
 * @param {Array} fileCreateMatch - Regex match result containing file path
 * @param {Function} onFileOpen - File open callback
 * @param {Object} selectedProject - Selected project object
 * @returns {JSX.Element} Rendered file create result
 */
export function renderFileCreateResult(fileCreateMatch, onFileOpen, selectedProject, authenticatedFetch) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className="font-medium">File created successfully</span>
      </div>
      <button
        onClick={async () => {
          if (!onFileOpen) return;

          // Fetch FULL file content with diff from git
          try {
            const response = await authenticatedFetch(`/api/git/file-with-diff?project=${encodeURIComponent(selectedProject?.name)}&file=${encodeURIComponent(fileCreateMatch[1])}`);
            const data = await response.json();

            if (!data.error && data.oldContent !== undefined && data.currentContent !== undefined) {
              onFileOpen(fileCreateMatch[1], {
                old_string: data.oldContent || '',
                new_string: data.currentContent || ''
              });
            } else {
              onFileOpen(fileCreateMatch[1]);
            }
          } catch (error) {
            console.error('Error fetching file diff:', error);
            onFileOpen(fileCreateMatch[1]);
          }
        }}
        className="text-xs font-mono bg-green-100 dark:bg-green-800/30 px-2 py-1 rounded text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 underline cursor-pointer"
      >
        {fileCreateMatch[1]}
      </button>
    </div>
  );
}

/**
 * Render Write tool result
 * @returns {JSX.Element} Rendered Write tool result
 */
export function renderWriteToolResult() {
  return (
    <div className="text-green-700 dark:text-green-300">
      <div className="flex items-center gap-2">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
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
 * @param {string} content - Tool result content
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @returns {JSX.Element} Rendered Read tool result
 */
export function renderReadToolResult(content, autoExpandTools) {
  return (
    <details open={autoExpandTools}>
      <summary className="text-sm text-green-700 dark:text-green-300 cursor-pointer hover:text-green-800 dark:hover:text-green-200 mb-2 flex items-center gap-2">
        <svg className="w-4 h-4 transition-transform details-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        View file content
      </summary>
      <div className="mt-2 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
        <div className="text-xs font-mono p-3 whitespace-pre-wrap break-words overflow-hidden">
          {content}
        </div>
      </div>
    </details>
  );
}

/**
 * Render long content with collapsible view
 * @param {string} content - Tool result content
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @returns {JSX.Element} Rendered long content
 */
export function renderLongContent(content, autoExpandTools) {
  return (
    <details open={autoExpandTools}>
      <summary className="text-sm text-green-700 dark:text-green-300 cursor-pointer hover:text-green-800 dark:hover:text-green-200 mb-2 flex items-center gap-2">
        <svg className="w-4 h-4 transition-transform details-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        View full output ({content.length} chars)
      </summary>
      <div className="mt-2 prose prose-sm max-w-none prose-green dark:prose-invert">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex]}
          components={markdownComponents}
        >
          {content}
        </ReactMarkdown>
      </div>
    </details>
  );
}