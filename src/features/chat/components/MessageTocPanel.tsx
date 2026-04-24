import React, { useCallback, useEffect, useRef, useState } from 'react';

import type { HeadingItem } from '@/utils/extractHeadings';

const TOC_MODE_KEY = 'message-toc-mode';
type TocMode = 'hover' | 'pinned';

function getSavedMode(): TocMode {
  try {
    const v = localStorage.getItem(TOC_MODE_KEY);
    return v === 'pinned' ? 'pinned' : 'hover';
  } catch {
    return 'hover';
  }
}

interface MessageTocPanelProps {
  headings: HeadingItem[];
  contentRef: React.RefObject<HTMLDivElement | null>;
  stickyRef: React.MutableRefObject<HTMLDivElement | null>;
  onExpandedChange?: (expanded: boolean) => void;
  onOpenReader?: () => void;
}

interface ResolvedHeading {
  level: number;
  text: string;
  id: string;
}

const MessageTocPanel: React.FC<MessageTocPanelProps> = ({
  headings,
  contentRef,
  stickyRef,
  onExpandedChange,
  onOpenReader,
}) => {
  const [mode, setMode] = useState<TocMode>(getSavedMode);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [resolvedHeadings, setResolvedHeadings] = useState<ResolvedHeading[]>([]);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const expanded = mode === 'pinned' || hoverExpanded;

  // Notify parent when expanded state changes
  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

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
    setHoverExpanded(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    collapseTimerRef.current = setTimeout(() => {
      setHoverExpanded(false);
    }, 300);
  }, []);

  // Toggle for touch/click (mobile)
  const handleButtonClick = useCallback(() => {
    setHoverExpanded((prev) => !prev);
  }, []);

  const toggleMode = useCallback(() => {
    setMode((prev) => {
      const next: TocMode = prev === 'pinned' ? 'hover' : 'pinned';
      try {
        localStorage.setItem(TOC_MODE_KEY, next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Scope to contentRef to avoid ID collisions across messages
  const handleClick = useCallback(
    (id: string) => {
      const container = contentRef.current;
      const el = container
        ? container.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
        : document.getElementById(id);
      if (!el) return;

      // Find Virtuoso's scroller container
      const scroller = container?.closest<HTMLElement>('[data-chat-scroll]');
      if (!scroller) {
        // fallback for non-Virtuoso contexts
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      // Manually compute target offset to avoid scrollIntoView misfiring in
      // nested overflow:hidden containers (Virtuoso virtualisation).
      const elRect = el.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const targetTop = elRect.top - scrollerRect.top + scroller.scrollTop - 16; // 16px padding
      scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
    },
    [contentRef]
  );

  if (resolvedHeadings.length === 0 && headings.length === 0) return null;

  const displayHeadings = resolvedHeadings.length > 0 ? resolvedHeadings : headings;
  const minLevel = Math.min(...displayHeadings.map((h) => h.level));

  // Two independent siblings (Fragment):
  // 1. Float button: float-right sticky, scrolls with content, triggers hover expand
  // 2. Absolute panel: positioned relative to contentRef (nearest positioned ancestor),
  //    spans full message height with sticky inner panel
  //
  // They CANNOT be parent-child because sticky creates a containing block,
  // which would make the panel position relative to the tiny button instead of contentRef.
  //
  // Hover anti-oscillation: both elements share the same timer-based handleMouseEnter/Leave.
  // Moving from button → gap → panel within 300ms keeps the panel open.
  return (
    <>
      {/* Float button — scrolls with content, becomes sticky at top */}
      <div
        data-toc
        className="float-right clear-right sticky top-4 z-20 ml-2"
        onMouseEnter={mode === 'hover' ? handleMouseEnter : undefined}
        onMouseLeave={mode === 'hover' ? handleMouseLeave : undefined}
      >
        <button
          onClick={mode === 'hover' ? handleButtonClick : undefined}
          className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs
            bg-white dark:bg-gray-800
            border border-gray-200/50 dark:border-gray-700/50
            text-gray-400 dark:text-gray-500
            hover:text-gray-600 dark:hover:text-gray-300
            shadow-sm transition-all${expanded ? ' invisible' : ''}`}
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
      </div>

      {/* Expanded panel — absolute to contentRef, sticky inner for scroll tracking */}
      {expanded && (
        <div
          data-toc
          className="absolute right-0 top-0 bottom-0 z-20 pointer-events-none"
          style={{ width: '208px' }}
        >
          <div
            ref={(el) => {
              stickyRef.current = el;
            }}
            className="sticky top-4 ml-4 w-48 pointer-events-auto"
            onMouseEnter={mode === 'hover' ? handleMouseEnter : undefined}
            onMouseLeave={mode === 'hover' ? handleMouseLeave : undefined}
          >
            <div className="bg-white dark:bg-gray-800 border border-gray-200/60 dark:border-gray-700/60 rounded-lg shadow-sm text-xs">
              {/* Header with reader + pin toggle */}
              <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 dark:border-gray-700/50">
                <span className="text-gray-500 dark:text-gray-400 font-medium">目录</span>
                <div className="flex items-center gap-1">
                  {onOpenReader && (
                    <button
                      onClick={onOpenReader}
                      className="p-0.5 rounded transition-colors text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
                      title="阅读模式"
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="15 3 21 3 21 9" />
                        <polyline points="9 21 3 21 3 15" />
                        <line x1="21" y1="3" x2="14" y2="10" />
                        <line x1="3" y1="21" x2="10" y2="14" />
                      </svg>
                    </button>
                  )}
                  <button
                    onClick={toggleMode}
                    className={`p-0.5 rounded transition-colors ${
                      mode === 'pinned'
                        ? 'text-blue-500 dark:text-blue-400'
                        : 'text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300'
                    }`}
                    title={mode === 'pinned' ? '取消固定' : '固定展开'}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
                      {mode === 'pinned' ? (
                        <path
                          fill="currentColor"
                          d="M16 12V4h1V2H7v2h1v8l-2 2v2h5v6l1 1 1-1v-6h5v-2l-2-2z"
                        />
                      ) : (
                        <path
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M16 12V4h1V2H7v2h1v8l-2 2v2h5v6l1 1 1-1v-6h5v-2l-2-2z"
                        />
                      )}
                    </svg>
                  </button>
                </div>
              </div>

              {/* Heading list */}
              <ul className="px-2 py-1.5 max-h-[50vh] overflow-y-auto space-y-0.5">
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
          </div>
        </div>
      )}
    </>
  );
};

export default MessageTocPanel;
