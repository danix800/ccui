import React from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { markdownComponents } from '@/utils/markdownComponents.jsx';

import type { UiMessage } from '@/types/ui-message';
import type { Components } from 'react-markdown';

interface ThinkingMessageProps {
  message?: UiMessage;
  provider?: string;
}

/**
 * ThinkingMessage component - Renders thinking/reasoning content in a collapsible format
 * Matches v1-baseline styling for consistency
 * @component
 */
const ThinkingMessage: React.FC<ThinkingMessageProps> = ({
  message,
  provider: _provider,
}: ThinkingMessageProps) => {
  const normalizePreview = (line: string): string => {
    return line
      .replace(/^[-*+]>?\s*/, '')
      .replace(/^#{1,6}\s*/, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/__(.*?)__/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/[*_]+/g, '')
      .replace(/^\*+|\*+$/g, '')
      .trim();
  };

  const content = String(message?.content || '');
  const firstLine = content
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const preview = firstLine ? normalizePreview(firstLine).slice(0, 300) : '...';

  return (
    <div className="text-sm text-gray-700 dark:text-gray-300">
      <details className="group">
        <summary className="cursor-pointer text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 font-medium flex items-center gap-2 min-w-0">
          <svg
            className="w-3 h-3 flex-shrink-0 transition-transform group-open:rotate-90"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          <span className="italic truncate">Thinking: {preview}</span>
        </summary>
        <div className="mt-2 pl-4 border-l-2 border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 text-sm">
          <div className="prose prose-sm max-w-none dark:prose-invert prose-gray">
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={markdownComponents as Components}
            >
              {content}
            </ReactMarkdown>
          </div>
        </div>
      </details>
    </div>
  );
};

export default ThinkingMessage;
