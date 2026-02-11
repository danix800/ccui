import React from 'react';
import { useTranslation } from 'react-i18next';

/** Message type for search tool */
interface Message {
  toolName?: string;
  toolInput?: string;
  toolResult?: {
    isError?: boolean;
    content?: string;
  };
  [key: string]: unknown;
}

interface SearchToolProps {
  message?: Message;
  onFileOpen?: () => void;
}

/**
 * SearchTool component - Renders Grep/Glob tools in minimized form
 * @component
 */
const SearchTool: React.FC<SearchToolProps> = ({
  message,
  onFileOpen: _onFileOpen,
}: SearchToolProps) => {
  const { t } = useTranslation('chat');

  if (!message) return null;

  return (
    <details className="group my-2">
      <summary className="list-none cursor-pointer bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-blue-400 dark:border-blue-500 pl-3 py-2 hover:bg-gray-100/50 dark:hover:bg-gray-700/30 transition-colors">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 flex-1 min-w-0">
            <svg
              className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <span className="font-medium flex-shrink-0">{message.toolName}</span>
            <span className="text-gray-400 dark:text-gray-500 flex-shrink-0">•</span>
            {message.toolInput &&
              (() => {
                try {
                  const input = JSON.parse(message.toolInput);
                  return (
                    <span className="font-mono truncate flex-1 min-w-0">
                      {input.pattern && (
                        <span>
                          {t('search.pattern')}{' '}
                          <span className="text-blue-600 dark:text-blue-400">{input.pattern}</span>
                        </span>
                      )}
                      {input.path && (
                        <span className="ml-2">
                          {t('search.in')} {input.path}
                        </span>
                      )}
                    </span>
                  );
                } catch (_e) {
                  return null;
                }
              })()}
          </div>
          {message.toolResult && (
            <span className="flex-shrink-0 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium transition-colors flex items-center gap-1">
              <span>{t('tools.searchResults')}</span>
              <svg
                className="w-3 h-3 transition-transform group-open:rotate-180"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </span>
          )}
        </div>
      </summary>
      {message.toolResult && (
        <div
          className={`mt-2 ml-3 p-3 rounded-lg border text-xs ${
            message.toolResult.isError
              ? 'bg-red-50/50 dark:bg-red-950/20 border-red-200/60 dark:border-red-800/60'
              : 'bg-green-50/50 dark:bg-green-950/20 border-green-200/60 dark:border-green-800/60'
          }`}
        >
          <pre className="whitespace-pre-wrap break-words font-mono text-gray-700 dark:text-gray-300 max-h-64 overflow-auto">
            {message.toolResult.content}
          </pre>
        </div>
      )}
    </details>
  );
};

export default SearchTool;
