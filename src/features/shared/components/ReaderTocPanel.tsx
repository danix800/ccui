// src/features/shared/components/ReaderTocPanel.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';

import type { HeadingItem } from '@/utils/extractHeadings';

interface ReaderTocPanelProps {
  headings: HeadingItem[];
  contentRef: React.RefObject<HTMLDivElement | null>;
  visible: boolean;
}

const ReaderTocPanel: React.FC<ReaderTocPanelProps> = ({ headings, contentRef, visible }) => {
  const [activeId, setActiveId] = useState<string>('');
  const rafRef = useRef(0);

  // Scroll-tracking: highlight the heading currently visible at the top
  const handleScroll = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const container = contentRef.current;
      if (!container) return;

      let currentId = '';

      for (const h of headings) {
        const el = container.querySelector(`[data-heading-id="${h.id}"]`);
        if (el) {
          const rect = el.getBoundingClientRect();
          const containerRect = container.getBoundingClientRect();
          // Consider a heading "active" if its top is within the top 40% of the container
          if (rect.top - containerRect.top <= containerRect.height * 0.4) {
            currentId = h.id;
          }
        }
      }

      setActiveId(currentId);
    });
  }, [headings, contentRef]);

  useEffect(() => {
    const container = contentRef.current;
    if (!container || !visible) return;

    container.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll(); // Initial check

    return () => {
      container.removeEventListener('scroll', handleScroll);
      cancelAnimationFrame(rafRef.current);
    };
  }, [contentRef, visible, handleScroll]);

  const scrollToHeading = (id: string) => {
    const container = contentRef.current;
    if (!container) return;
    const el = container.querySelector(`[data-heading-id="${id}"]`) as HTMLElement | null;
    if (el) {
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      container.scrollTop += elRect.top - containerRect.top - 20;
    }
  };

  if (!visible) return null;

  return (
    <nav className="w-60 flex-shrink-0 border-r border-gray-200 dark:border-gray-800 overflow-y-auto py-4 px-3 sticky top-0 self-start max-h-[calc(100vh-4rem)]">
      <h3 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3 px-2">
        Contents
      </h3>
      <ul className="space-y-0.5">
        {headings.map((h) => (
          <li key={h.id}>
            <button
              type="button"
              onClick={() => scrollToHeading(h.id)}
              className={`w-full text-left text-xs py-1.5 px-2 rounded-md truncate transition-colors ${
                activeId === h.id
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 font-medium'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
              style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}
              title={h.text}
            >
              {h.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export default React.memo(ReaderTocPanel);
