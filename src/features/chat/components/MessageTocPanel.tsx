import React, { useCallback, useEffect, useRef, useState } from 'react';

import type { HeadingItem } from '@/utils/extractHeadings';

const TOC_MODE_KEY = 'message-toc-mode';
const TOC_WIDTH_PX = 204; // w-48 (192px) + ml-3 (12px)
const REFLOW_ATTR = 'data-toc-reflow';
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
}

interface ResolvedHeading {
  level: number;
  text: string;
  id: string;
}

/**
 * Clear all JS-applied reflow margins from a container's children.
 */
function clearReflowMargins(container: Element) {
  const reflowed = container.querySelectorAll<HTMLElement>(`[${REFLOW_ATTR}]`);
  for (const el of reflowed) {
    el.style.marginRight = '';
    el.removeAttribute(REFLOW_ATTR);
  }
}

/**
 * Apply margin-right to direct children of the prose container that
 * vertically overlap with the TOC panel but are NOT already reflowed
 * by the CSS float (i.e., elements below the float's natural height).
 */
function applyReflowMargins(prose: Element, tocEl: HTMLElement) {
  const tocRect = tocEl.getBoundingClientRect();
  const children = prose.children;

  for (let i = 0; i < children.length; i++) {
    const child = children[i] as HTMLElement;
    // Skip the TOC wrapper itself
    if (child.contains(tocEl) || child === tocEl) continue;
    if (!child.getBoundingClientRect) continue;

    const childRect = child.getBoundingClientRect();
    // Check vertical overlap with TOC panel
    const overlaps = childRect.top < tocRect.bottom && childRect.bottom > tocRect.top;
    // Check if right edge would be behind the TOC (not already reflowed by float)
    const needsReflow = overlaps && childRect.right > tocRect.left;

    if (needsReflow) {
      if (!child.hasAttribute(REFLOW_ATTR)) {
        child.style.marginRight = `${TOC_WIDTH_PX}px`;
        child.setAttribute(REFLOW_ATTR, '');
      }
    } else {
      if (child.hasAttribute(REFLOW_ATTR)) {
        child.style.marginRight = '';
        child.removeAttribute(REFLOW_ATTR);
      }
    }
  }
}

const MessageTocPanel: React.FC<MessageTocPanelProps> = ({ headings, contentRef }) => {
  const [mode, setMode] = useState<TocMode>(getSavedMode);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [resolvedHeadings, setResolvedHeadings] = useState<ResolvedHeading[]>([]);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tocRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const expanded = mode === 'pinned' || hoverExpanded;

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

  // JS-driven dynamic reflow: on scroll, add margin-right to prose children
  // that overlap with the sticky TOC panel but aren't reflowed by the CSS float.
  useEffect(() => {
    const container = contentRef.current;
    const tocEl = tocRef.current;

    if (!container || !tocEl || !expanded) {
      // Clear any leftover reflow margins when collapsed
      if (container) {
        const prose = container.querySelector('.prose');
        if (prose) clearReflowMargins(prose);
      }
      return;
    }

    const prose = container.querySelector('.prose') ?? container;
    const scrollParent =
      container.closest('.overflow-y-auto') ?? container.closest('[data-chat-scroll]');

    const updateReflow = () => {
      applyReflowMargins(prose, tocEl);
    };

    // Initial application
    requestAnimationFrame(updateReflow);

    const onScroll = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(updateReflow);
    };

    scrollParent?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      scrollParent?.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      clearReflowMargins(prose);
    };
  }, [expanded, contentRef]);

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

  const handleClick = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  if (resolvedHeadings.length === 0 && headings.length === 0) return null;

  const displayHeadings = resolvedHeadings.length > 0 ? resolvedHeadings : headings;
  const minLevel = Math.min(...displayHeadings.map((h) => h.level));

  const hoverHandlers =
    mode === 'hover' ? { onMouseEnter: handleMouseEnter, onMouseLeave: handleMouseLeave } : {};

  // Collapsed: small float-right pill, minimal layout impact
  if (!expanded) {
    return (
      <div
        className="hidden xl:block float-right clear-right sticky top-4 z-10 ml-2"
        {...(mode === 'hover' ? { onMouseEnter: handleMouseEnter } : {})}
      >
        <button
          className="flex items-center gap-1 px-2 py-1.5 rounded-md text-xs
            bg-white dark:bg-gray-800
            border border-gray-200/50 dark:border-gray-700/50
            text-gray-400 dark:text-gray-500
            hover:text-gray-600 dark:hover:text-gray-300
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
      </div>
    );
  }

  // Expanded: float-right + sticky for initial reflow, JS handles the rest
  return (
    <div
      ref={tocRef}
      className="hidden xl:block float-right clear-right sticky top-4 z-10 ml-3 mb-2 w-48"
      {...hoverHandlers}
    >
      <div className="bg-white dark:bg-gray-800 border border-gray-200/60 dark:border-gray-700/60 rounded-lg shadow-sm text-xs">
        {/* Header with pin toggle */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 dark:border-gray-700/50">
          <span className="text-gray-500 dark:text-gray-400 font-medium">目录</span>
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
    </div>
  );
};

export default MessageTocPanel;
