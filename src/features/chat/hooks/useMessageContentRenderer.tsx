import React, { useMemo, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import MessageTocPanel from '@/features/chat/components/MessageTocPanel';
import { extractHeadings } from '@/utils/extractHeadings';
import { markdownComponents, resetHeadingCounter } from '@/utils/markdownComponents';
import { formatUsageLimitText } from '@/utils/messageUtils';

import type { Components } from 'react-markdown';

interface Message {
  content: string;
  type: string;
  reasoning?: string;
}

const MIN_CONTENT_LENGTH = 2000;
const MIN_HEADING_COUNT = 3;

/**
 * Hook to render message content based on message type and properties
 * @param message - The message object
 * @param showThinking - Whether to show thinking content
 * @returns Function that returns rendered message content JSX
 */
export function useMessageContentRenderer(
  message: Message,
  showThinking: boolean
): () => JSX.Element {
  const contentRef = useRef<HTMLDivElement | null>(null);

  const content = useMemo(
    () => formatUsageLimitText(String(message.content || '')),
    [message.content]
  );

  const headings = useMemo(() => {
    if (message.type !== 'assistant' || content.length < MIN_CONTENT_LENGTH) return [];
    return extractHeadings(content);
  }, [content, message.type]);

  const showToc = headings.length >= MIN_HEADING_COUNT;

  const renderRegularMessage = (): JSX.Element => {
    // Detect if content is pure JSON (starts with { or [)
    const trimmedContent = content.trim();
    if (
      (trimmedContent.startsWith('{') || trimmedContent.startsWith('[')) &&
      (trimmedContent.endsWith('}') || trimmedContent.endsWith(']'))
    ) {
      try {
        const parsed = JSON.parse(trimmedContent);
        const formatted = JSON.stringify(parsed, null, 2);

        return (
          <div className="my-2">
            <div className="flex items-center gap-2 mb-2 text-sm text-gray-600 dark:text-gray-400">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                />
              </svg>
              <span className="font-medium">JSON Response</span>
            </div>
            <div className="bg-gray-800 dark:bg-gray-900 border border-gray-600/30 dark:border-gray-700 rounded-lg overflow-hidden">
              <pre className="p-4 overflow-x-auto">
                <code className="text-gray-100 dark:text-gray-200 text-sm font-mono block whitespace-pre">
                  {formatted}
                </code>
              </pre>
            </div>
          </div>
        );
      } catch (_e) {
        // Not valid JSON, fall through to normal rendering
      }
    }

    // Normal rendering for non-JSON content
    if (message.type === 'assistant') {
      // Reset heading id counter before each render
      resetHeadingCounter();

      return (
        <div className={showToc ? 'flex gap-4 xl:gap-6' : ''} ref={contentRef}>
          <div className="prose prose-sm max-w-none dark:prose-invert prose-gray min-w-0 flex-1">
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={markdownComponents as Components}
            >
              {content}
            </ReactMarkdown>
          </div>
          {showToc && <MessageTocPanel headings={headings} contentRef={contentRef} />}
        </div>
      );
    }

    return <div className="whitespace-pre-wrap">{content}</div>;
  };

  const renderContentWithThinking = (): JSX.Element => {
    return (
      <div className="text-sm text-gray-700 dark:text-gray-300">
        {/* Thinking accordion for reasoning */}
        {showThinking && message.reasoning && (
          <details className="mb-3">
            <summary className="cursor-pointer text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 font-medium">
              💭 Thinking...
            </summary>
            <div className="mt-2 pl-4 border-l-2 border-gray-300 dark:border-gray-600 italic text-gray-600 dark:text-gray-400 text-sm">
              <div className="whitespace-pre-wrap">{message.reasoning}</div>
            </div>
          </details>
        )}

        {renderRegularMessage()}
      </div>
    );
  };

  return renderContentWithThinking;
}
