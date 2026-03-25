import React, { useCallback, useEffect, useRef, useState } from 'react';

import type { HeadingItem } from '@/utils/extractHeadings';

interface MessageTocPanelProps {
  headings: HeadingItem[];
  contentRef: React.RefObject<HTMLDivElement | null>;
}

interface ResolvedHeading {
  level: number;
  text: string;
  id: string;
}

const MessageTocPanel: React.FC<MessageTocPanelProps> = ({ headings, contentRef }) => {
  const [expanded, setExpanded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [resolvedHeadings, setResolvedHeadings] = useState<ResolvedHeading[]>([]);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Resolve actual heading IDs from the DOM after render
  useEffect(() => {
    const container = contentRef.current;
    if (!container || headings.length === 0) return;

    const timer = setTimeout(() => {
      const domHeadings = container.querySelectorAll<HTMLElement>(
        'h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'
      );
      const resolved: ResolvedHeading[] = Array.from(domHeadings).map((el) => ({
        level: parseInt(el.tagName[1], 10),
        text: el.textContent ?? '',
        id: el.id,
      }));
      setResolvedHeadings(resolved);
    }, 50);

    return () => clearTimeout(timer);
  }, [headings, contentRef]);

  // Scroll spy using IntersectionObserver
  useEffect(() => {
    const container = contentRef.current;
    if (!container || resolvedHeadings.length === 0) return;

    const scrollParent =
      container.closest('[data-chat-scroll]') ?? container.closest('.overflow-y-auto');

    observerRef.current?.disconnect();

    const headingElements: HTMLElement[] = [];
    for (const h of resolvedHeadings) {
      const el = container.querySelector<HTMLElement>(`#${CSS.escape(h.id)}`);
      if (el) headingElements.push(el);
    }

    if (headingElements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        root: scrollParent as Element | null,
        rootMargin: '-10% 0px -70% 0px',
        threshold: 0,
      }
    );

    observerRef.current = observer;
    for (const el of headingElements) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [resolvedHeadings, contentRef]);

  const handleMouseEnter = useCallback(() => {
    if (collapseTimerRef.current) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    setExpanded(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    collapseTimerRef.current = setTimeout(() => {
      setExpanded(false);
    }, 300);
  }, []);

  const handleClick = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  if (resolvedHeadings.length === 0 && headings.length === 0) return null;

  const displayHeadings = resolvedHeadings.length > 0 ? resolvedHeadings : headings;
  const minLevel = Math.min(...displayHeadings.map((h) => h.level));

  return (
    <div
      className="message-toc-panel float-right sticky top-4 ml-3 mb-2 z-10 hidden xl:block"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {!expanded ? (
        /* Collapsed: small pill indicator */
        <button
          className="flex items-center gap-1 px-2 py-1.5 rounded-md text-xs
            bg-white/70 dark:bg-gray-800/70 backdrop-blur-sm
            border border-gray-200/50 dark:border-gray-700/50
            text-gray-400 dark:text-gray-500
            hover:text-gray-600 dark:hover:text-gray-300
            hover:bg-white/90 dark:hover:bg-gray-800/90
            shadow-sm transition-all"
          title="目录"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 6h16M4 12h16M4 18h12"
            />
          </svg>
        </button>
      ) : (
        /* Expanded: full TOC panel */
        <div className="w-48 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-gray-200/60 dark:border-gray-700/60 rounded-lg shadow-md text-xs animate-in fade-in duration-150">
          {/* Header */}
          <div className="px-3 py-2 text-gray-500 dark:text-gray-400 font-medium border-b border-gray-100 dark:border-gray-700/50">
            目录
          </div>

          {/* Heading list */}
          <ul className="px-2 py-1.5 max-h-[60vh] overflow-y-auto space-y-0.5">
            {displayHeadings.map((h) => {
              const indent = (h.level - minLevel) * 12;
              const isActive = activeId === h.id;
              return (
                <li key={h.id}>
                  <button
                    onClick={() => handleClick(h.id)}
                    className={`w-full text-left px-2 py-1 rounded transition-colors truncate block ${
                      isActive
                        ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 font-medium'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/50'
                    }`}
                    style={{ paddingLeft: `${8 + indent}px` }}
                    title={h.text}
                  >
                    {h.text}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};

export default MessageTocPanel;
