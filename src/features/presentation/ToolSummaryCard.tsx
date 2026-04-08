// src/features/presentation/ToolSummaryCard.tsx
import React, { useState } from 'react';

import type { AppChatMessage } from '@/types/ui-message';

interface ToolSummaryCardProps {
  message: AppChatMessage;
  summary: string;
  fontSize: string;
}

const ToolSummaryCard: React.FC<ToolSummaryCardProps> = ({ message, summary, fontSize }) => {
  const [expanded, setExpanded] = useState(false);

  const isError =
    typeof message.toolResult === 'object' &&
    message.toolResult !== null &&
    'isError' in message.toolResult &&
    message.toolResult.isError;

  const resultContent =
    typeof message.toolResult === 'string'
      ? message.toolResult
      : typeof message.toolResult === 'object' && message.toolResult !== null
        ? message.toolResult.content
        : '';

  return (
    <div className="my-1">
      <button
        onClick={() => setExpanded((v) => !v)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors w-full text-left ${fontSize} ${
          isError
            ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800'
            : 'bg-gray-100 dark:bg-gray-800/50 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
        } hover:bg-gray-200 dark:hover:bg-gray-700`}
      >
        <span className="text-xs opacity-60">{expanded ? '▼' : '▶'}</span>
        <span className="font-mono text-xs opacity-50">{message.toolName}</span>
        <span className="truncate flex-1">{summary}</span>
        {isError && <span className="text-xs text-red-500">failed</span>}
      </button>

      {expanded && resultContent && (
        <div className="mt-1 ml-6 p-3 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 overflow-x-auto">
          <pre className="text-xs font-mono whitespace-pre-wrap text-gray-600 dark:text-gray-400 max-h-64 overflow-y-auto">
            {typeof resultContent === 'string' && resultContent.length > 2000
              ? resultContent.slice(0, 2000) + '\n... (truncated)'
              : resultContent}
          </pre>
        </div>
      )}
    </div>
  );
};

export default ToolSummaryCard;
