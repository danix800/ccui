// src/features/presentation/PresentationMessage.tsx
import React from 'react';

import Markdown from '@/features/chat/components/Markdown';
import ToolSummaryCard from '@/features/presentation/ToolSummaryCard';

import type { FilteredMessage, FontSize } from '@/features/presentation/types';

interface PresentationMessageProps {
  item: FilteredMessage;
  fontSize: FontSize;
}

const FONT_CLASS: Record<FontSize, string> = {
  normal: 'text-base',
  large: 'text-lg',
  xlarge: 'text-xl',
};

const PresentationMessage: React.FC<PresentationMessageProps> = ({ item, fontSize }) => {
  const { message, collapsed, summary } = item;
  const fontClass = FONT_CLASS[fontSize];

  // Collapsed tool call → show summary card
  if (collapsed && message.isToolUse) {
    return <ToolSummaryCard message={message} summary={summary} fontSize={fontClass} />;
  }

  // User message
  if (message.type === 'user') {
    return (
      <div className="flex justify-end my-4">
        <div
          className={`max-w-[80%] px-5 py-3 rounded-2xl bg-blue-600 text-white shadow-sm ${fontClass}`}
        >
          <Markdown className="prose-invert">{message.content}</Markdown>
        </div>
      </div>
    );
  }

  // Assistant message
  if (message.type === 'assistant' && !message.isToolUse) {
    return (
      <div className="my-4">
        <div className={`${fontClass} text-gray-800 dark:text-gray-100`}>
          <Markdown className="prose dark:prose-invert prose-lg max-w-none">
            {message.content}
          </Markdown>
        </div>
      </div>
    );
  }

  // Non-collapsed tool use (in 'all' filter mode)
  if (message.isToolUse) {
    return (
      <div className="my-2">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs font-mono text-gray-400 dark:text-gray-500">
            {message.toolName}
          </span>
        </div>
        {message.toolInput && (
          <pre className="text-sm font-mono p-3 rounded-lg bg-gray-100 dark:bg-gray-800/50 text-gray-700 dark:text-gray-300 overflow-x-auto max-h-48 overflow-y-auto border border-gray-200 dark:border-gray-700">
            {typeof message.toolInput === 'string' && message.toolInput.length > 1000
              ? message.toolInput.slice(0, 1000) + '\n...'
              : message.toolInput}
          </pre>
        )}
      </div>
    );
  }

  // Fallback: render content if present
  if (message.content) {
    return (
      <div className={`my-2 ${fontClass} text-gray-700 dark:text-gray-300`}>
        <Markdown>{message.content}</Markdown>
      </div>
    );
  }

  return null;
};

export default PresentationMessage;
