import React, { useCallback, useEffect, useMemo, useRef } from 'react';

import { useMarkdownReader } from '@/contexts/MarkdownReaderContext';
import Markdown from '@/features/chat/components/Markdown';
import MessageTocPanel from '@/features/chat/components/MessageTocPanel';
import SessionIdentityCard from '@/features/chat/components/SessionIdentityCard';
import { extractHeadings } from '@/utils/extractHeadings';
import { markdownComponents, resetHeadingCounter } from '@/utils/markdownComponents';
import { formatUsageLimitText } from '@/utils/messageUtils';
import { extractSessionIdentities } from '@/utils/sessionIdentityParser';

import type { Components } from 'react-markdown';

interface Message {
  content: string;
  type: string;
  reasoning?: string;
}

const MIN_CONTENT_LENGTH = 2000;
const MIN_HEADING_COUNT = 2;

// TOC panel width (w-48 = 192px) + gap (ml-4 = 16px)
const TOC_MARGIN_PX = 208;

/**
 * Hook to render message content based on message type and properties
 * @param message - The message object
 * @param showThinking - Whether to show thinking content
 * @param onNavigateToSession - Optional handler for clicks on
 *   `*[title](path::app-id)` session-reference badges embedded inside
 *   assistant message bodies. Forwarded to `<Markdown>`.
 * @returns Function that returns rendered message content JSX
 */
export function useMessageContentRenderer(
  message: Message,
  showThinking: boolean,
  onNavigateToSession?: (projectPath: string, appSessionId: string) => void
): () => JSX.Element {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const proseRef = useRef<HTMLDivElement | null>(null);
  const tocStickyRef = useRef<HTMLDivElement | null>(null);
  const tocExpandedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const { openReader } = useMarkdownReader();

  const rawContent = useMemo(
    () => formatUsageLimitText(String(message.content || '')),
    [message.content]
  );

  const { cleanText: content, identities } = useMemo(
    () => extractSessionIdentities(rawContent),
    [rawContent]
  );

  const headings = useMemo(() => {
    if (message.type !== 'assistant' || content.length < MIN_CONTENT_LENGTH) return [];
    return extractHeadings(content);
  }, [content, message.type]);

  const showToc = headings.length >= MIN_HEADING_COUNT;

  // Remove dynamic margin-right from all prose direct children
  const clearMargins = useCallback(() => {
    const proseEl = proseRef.current;
    if (!proseEl) return;
    for (const child of Array.from(proseEl.children) as HTMLElement[]) {
      if (child.hasAttribute('data-toc')) continue;
      child.style.marginRight = '';
      child.style.transition = '';
    }
  }, []);

  // Apply margin-right to prose children that visually overlap the sticky TOC panel
  const updateMargins = useCallback(() => {
    const proseEl = proseRef.current;
    if (!proseEl) return;

    if (!tocExpandedRef.current || !tocStickyRef.current) {
      clearMargins();
      return;
    }

    const tocRect = tocStickyRef.current.getBoundingClientRect();

    for (const child of Array.from(proseEl.children) as HTMLElement[]) {
      if (child.hasAttribute('data-toc')) continue;
      const childRect = child.getBoundingClientRect();
      const overlapsVertically = childRect.top < tocRect.bottom && childRect.bottom > tocRect.top;
      child.style.transition = 'margin-right 0.2s ease';
      child.style.marginRight = overlapsVertically ? `${TOC_MARGIN_PX}px` : '';
    }
  }, [clearMargins]);

  // Throttle scroll updates via rAF
  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(updateMargins);
  }, [updateMargins]);

  // Called by MessageTocPanel when its expanded state changes
  const handleTocExpandedChange = useCallback(
    (expanded: boolean) => {
      tocExpandedRef.current = expanded;
      if (!expanded) {
        clearMargins();
      } else {
        requestAnimationFrame(updateMargins);
      }
    },
    [clearMargins, updateMargins]
  );

  // Attach scroll listener to the chat scroll container
  useEffect(() => {
    if (!showToc) {
      clearMargins();
      return;
    }

    const container = contentRef.current;
    if (!container) return;

    const scrollParent =
      container.closest<HTMLElement>('[data-chat-scroll]') ??
      container.closest<HTMLElement>('.overflow-y-auto');
    if (!scrollParent) return;

    scrollParent.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });

    return () => {
      scrollParent.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      clearMargins();
    };
  }, [showToc, handleScroll, clearMargins]);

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
        <div ref={contentRef} className="relative">
          <div
            ref={proseRef}
            className="prose prose-sm max-w-none dark:prose-invert prose-gray min-w-0"
          >
            {showToc && (
              <MessageTocPanel
                headings={headings}
                contentRef={contentRef}
                stickyRef={tocStickyRef}
                onExpandedChange={handleTocExpandedChange}
                onOpenReader={() => openReader(content)}
              />
            )}
            <Markdown
              components={markdownComponents as Components}
              onNavigateToSession={onNavigateToSession}
            >
              {content}
            </Markdown>
          </div>
          {identities.length > 0 && (
            <div className="not-prose mt-1">
              {identities.map((identity, idx) => (
                <SessionIdentityCard key={idx} identity={identity} />
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <>
        <div className="whitespace-pre-wrap">{content}</div>
        {identities.length > 0 && (
          <div className="mt-1">
            {identities.map((identity, idx) => (
              <SessionIdentityCard key={idx} identity={identity} />
            ))}
          </div>
        )}
      </>
    );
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
