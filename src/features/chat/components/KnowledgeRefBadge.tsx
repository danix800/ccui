import { ThumbsDown, ThumbsUp } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

export interface KnowledgeToolEntry {
  id: string;
  content: string;
  category: string;
  confidence: number;
}

interface KnowledgeRefBadgeProps {
  entries: KnowledgeToolEntry[];
  feedbacks: Record<string, 'good' | 'poor'>;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}

/**
 * Render simple inline markdown: **bold**, `code`, and line breaks.
 */
function renderFormattedContent(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-gray-900 dark:text-gray-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-700 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

/**
 * Content popover that appears on hover with the full knowledge entry text.
 * Uses a React portal to render at document.body level, avoiding overflow clipping.
 */
export const ContentPopover: React.FC<{ content: string; children: React.ReactNode }> = ({
  content,
  children,
}) => {
  const [show, setShow] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleEnter = useCallback(() => {
    timeoutRef.current = setTimeout(() => {
      if (triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const showAbove = rect.top > 200;
        setCoords({
          top: showAbove ? rect.top + window.scrollY : rect.bottom + window.scrollY + 4,
          left: rect.left + window.scrollX,
        });
      }
      setShow(true);
    }, 300);
  }, []);

  const handleLeave = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setShow(false);
  }, []);

  // Clean up timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  if (content.length <= 60) {
    return <>{children}</>;
  }

  return (
    <span
      ref={triggerRef}
      className="relative flex-1 min-w-0"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      {children}
      {show &&
        coords &&
        createPortal(
          <div
            style={{
              position: 'absolute',
              top: coords.top,
              left: coords.left,
              transform:
                triggerRef.current && triggerRef.current.getBoundingClientRect().top > 200
                  ? 'translateY(-100%) translateY(-8px)'
                  : undefined,
            }}
            className="z-[9999] w-80 max-w-[90vw] p-3 rounded-lg shadow-lg border
              bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-600
              text-xs text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap break-words"
          >
            {renderFormattedContent(content)}
          </div>,
          document.body
        )}
    </span>
  );
};

export const KnowledgeRefBadge: React.FC<KnowledgeRefBadgeProps> = ({
  entries,
  feedbacks,
  onFeedback,
}) => {
  if (entries.length === 0) return null;

  return (
    <div className="mt-2 space-y-1 border-t border-gray-200 dark:border-gray-700 pt-2">
      {entries.map((entry) => {
        const fb = feedbacks[entry.id] ?? null;
        return (
          <div key={entry.id} className="flex items-center gap-2 text-xs">
            <span
              className={`flex-shrink-0 px-1 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}
            >
              {entry.category}
            </span>
            <ContentPopover content={entry.content}>
              <span className="block truncate text-gray-600 dark:text-gray-400 cursor-default">
                {entry.content}
              </span>
            </ContentPopover>
            <span className="flex-shrink-0 text-gray-400 tabular-nums">
              {entry.confidence.toFixed(2)}
            </span>
            <button
              onClick={() => onFeedback(entry.id, fb === 'good' ? null : 'good')}
              className={`flex-shrink-0 p-0.5 rounded ${fb === 'good' ? 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/40' : 'text-gray-300 hover:text-green-500'}`}
            >
              <ThumbsUp className="w-3 h-3" />
            </button>
            <button
              onClick={() => onFeedback(entry.id, fb === 'poor' ? null : 'poor')}
              className={`flex-shrink-0 p-0.5 rounded ${fb === 'poor' ? 'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/40' : 'text-gray-300 hover:text-red-500'}`}
            >
              <ThumbsDown className="w-3 h-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
