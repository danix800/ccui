import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';

const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

export interface KnowledgeToolEntry {
  id: string;
  title: string; // empty string if no title
  content: string;
  category: string;
  confidence: number;
  status?: string;
}

interface KnowledgeRefBadgeProps {
  entries: KnowledgeToolEntry[];
  onFeedback: (entryId: string, rating: 'good' | 'poor') => Promise<number | undefined>;
  variant?: 'query' | 'save';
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
 * Module-level cache for lazily-fetched knowledge entry content.
 * Shared across all ContentPopover instances; lives for the page session.
 */
const contentCache = new Map<string, string>();

/**
 * Content popover that appears on hover with the full knowledge entry text.
 * Uses a React portal to render at document.body level, avoiding overflow clipping.
 *
 * When `content` is empty and `entryId` is provided, fetches the full entry
 * content on first hover via `batch-get` API and caches the result.
 */
export const ContentPopover: React.FC<{
  content: string;
  alwaysShow?: boolean;
  entryId?: string;
  children: React.ReactNode;
}> = ({ content, alwaysShow = false, entryId, children }) => {
  const [show, setShow] = useState(false);
  const [fetchedContent, setFetchedContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayContent = fetchedContent ?? content;
  const canFetch = !content && !!entryId;

  // Position popover after each render — runs before browser paint, no flicker
  useLayoutEffect(() => {
    const el = popoverRef.current;
    const trigger = triggerRef.current;
    if (!show || !el || !trigger) return;

    const triggerRect = trigger.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const gap = 8;
    const pad = 8; // viewport edge padding

    const spaceAbove = triggerRect.top - gap - pad;
    const spaceBelow = vh - triggerRect.bottom - gap - pad;
    const above = spaceAbove > spaceBelow;
    const maxH = Math.min(vh * 0.5, above ? spaceAbove : spaceBelow);

    el.style.maxHeight = `${maxH}px`;

    // Measure actual height after constraining
    const h = el.offsetHeight;
    const w = el.offsetWidth;

    // Vertical placement
    if (above) {
      el.style.top = `${triggerRect.top - gap - h}px`;
    } else {
      el.style.top = `${triggerRect.bottom + gap}px`;
    }

    // Horizontal: clamp within viewport
    let left = triggerRect.left;
    if (left + w > vw - pad) left = vw - w - pad;
    if (left < pad) left = pad;
    el.style.left = `${left}px`;

    el.style.visibility = 'visible';
  }, [show, displayContent, loading]);

  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimeoutRef.current = setTimeout(() => {
      setShow(false);
    }, 150);
  }, [cancelClose]);

  const handleEnter = useCallback(() => {
    cancelClose();
    timeoutRef.current = setTimeout(() => {
      setShow(true);

      // Lazy-fetch content if empty but entryId is available
      if (canFetch && !fetchedContent) {
        const cached = contentCache.get(entryId!);
        if (cached) {
          setFetchedContent(cached);
        } else {
          setLoading(true);
          authenticatedFetch('/api/internal/knowledge/batch-get', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ids: [entryId],
              includeDeprecated: true,
              skipUsageTracking: true,
            }),
          })
            .then((r) => r.json())
            .then((data: { entries?: Array<{ content?: string }> }) => {
              const c = data.entries?.[0]?.content ?? '';
              contentCache.set(entryId!, c);
              setFetchedContent(c);
            })
            .catch(() => {
              /* best-effort */
            })
            .finally(() => setLoading(false));
        }
      }
    }, 300);
  }, [cancelClose, canFetch, entryId, fetchedContent]);

  const handleLeave = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    scheduleClose();
  }, [scheduleClose]);

  // Clean up timeouts on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, []);

  // No popover: short content and not fetchable
  const isShort = !alwaysShow && content.length <= 60;
  const shouldSkip = isShort && !canFetch;

  return (
    <span
      ref={triggerRef}
      className="relative flex-1 min-w-0"
      onMouseEnter={shouldSkip ? undefined : handleEnter}
      onMouseLeave={shouldSkip ? undefined : handleLeave}
    >
      {children}
      {!shouldSkip &&
        show &&
        createPortal(
          <div
            ref={popoverRef}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            style={{ visibility: 'hidden' }}
            className="fixed z-[9999] w-[28rem] max-w-[90vw] overflow-y-auto p-3 rounded-lg shadow-lg border
              bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-600
              text-xs text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap break-words"
          >
            {loading ? (
              <span className="text-gray-400 italic">Loading...</span>
            ) : displayContent ? (
              renderFormattedContent(displayContent)
            ) : (
              <span className="text-gray-400 italic">No content</span>
            )}
          </div>,
          document.body
        )}
    </span>
  );
};

/**
 * Knowledge query result card — collapsible, matching KnowledgeInjectionCard style.
 * Default collapsed, expand to show all entries.
 */
export const KnowledgeRefBadge: React.FC<KnowledgeRefBadgeProps> = ({
  entries,
  onFeedback,
  variant = 'query',
}) => {
  const { t } = useTranslation('chat');
  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem('expandKnowledge') === 'true';
    } catch {
      return false;
    }
  });
  const [confidenceOverrides, setConfidenceOverrides] = useState<Record<string, number>>({});
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});

  // Fetch current status for all referenced entries (they may have been deleted/deprecated since)
  useEffect(() => {
    if (entries.length === 0) return;
    const ids = entries.map((e) => e.id);
    fetch('/api/internal/knowledge/batch-get', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, includeDeprecated: true, skipUsageTracking: true }),
    })
      .then((r) => r.json())
      .then((data: { entries?: Array<{ id: string; status: string }> }) => {
        if (!data.entries) return;
        const map: Record<string, string> = {};
        for (const e of data.entries) {
          if (e.status !== 'active') map[e.id] = e.status;
        }
        // IDs not returned at all → hard-deleted
        for (const id of ids) {
          if (!data.entries.some((e) => e.id === id)) map[id] = 'deleted';
        }
        if (Object.keys(map).length > 0) setStatusOverrides(map);
      })
      .catch(() => {
        /* silent — status display is best-effort */
      });
  }, [entries]);

  const i18nPrefix = variant === 'save' ? 'memory.saveResult' : 'memory.queryResult';

  const handleFeedback = useCallback(
    async (entryId: string, rating: 'good' | 'poor') => {
      const newConfidence = await onFeedback(entryId, rating);
      if (newConfidence !== undefined) {
        setConfidenceOverrides((prev) => ({ ...prev, [entryId]: newConfidence }));
      }
    },
    [onFeedback]
  );

  if (entries.length === 0) return null;

  if (!expanded) {
    return (
      <div className="mt-2">
        <button
          onClick={() => setExpanded(true)}
          className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{t(`${i18nPrefix}.collapsedSummary`, { count: entries.length })}</span>
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <div className="border border-blue-200 dark:border-blue-800 rounded-lg bg-blue-50/50 dark:bg-blue-950/30">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-blue-200/50 dark:border-blue-800/50">
          <div className="flex items-center gap-2 text-xs font-medium text-blue-700 dark:text-blue-300">
            <BookOpen className="w-3.5 h-3.5" />
            {t(`${i18nPrefix}.title`, { count: entries.length })}
          </div>
          <button
            onClick={() => setExpanded(false)}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Entries */}
        <div className="divide-y divide-blue-100 dark:divide-blue-900/50">
          {entries.map((entry, index) => {
            const currentStatus = statusOverrides[entry.id] ?? entry.status;
            const isDeleted = currentStatus === 'deleted';
            const isDeprecated = currentStatus === 'deprecated';
            const isContested = currentStatus === 'contested';
            const isInactive = isDeleted || isDeprecated;
            return (
              <div
                key={entry.id}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs overflow-hidden ${isInactive ? 'opacity-50' : ''}`}
              >
                <span className="flex-shrink-0 w-5 text-left text-[10px] text-gray-400 tabular-nums">
                  {index + 1}
                </span>
                <ContentPopover content={entry.content} alwaysShow={!!entry.title}>
                  <span
                    className={`block truncate cursor-default ${
                      isDeleted
                        ? 'line-through text-gray-400 dark:text-gray-500'
                        : isDeprecated
                          ? 'text-gray-400 dark:text-gray-500'
                          : isContested
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {entry.title || entry.content}
                  </span>
                </ContentPopover>
                {isDeleted && (
                  <Trash2 className="flex-shrink-0 w-3 h-3 text-red-400 dark:text-red-500" />
                )}
                {isContested && (
                  <AlertTriangle className="flex-shrink-0 w-3 h-3 text-amber-500 dark:text-amber-400" />
                )}
                <span
                  className={`flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}
                >
                  {entry.category}
                </span>
                <span className="flex-shrink-0 text-xs text-gray-400 tabular-nums w-8 text-right">
                  {(confidenceOverrides[entry.id] ?? entry.confidence).toFixed(2)}
                </span>
                <div className="flex gap-1 flex-shrink-0">
                  <button
                    onClick={() => handleFeedback(entry.id, 'good')}
                    disabled={isInactive}
                    className={`p-0.5 rounded transition-colors ${isInactive ? 'opacity-30 cursor-not-allowed' : ''} text-gray-300 hover:text-green-500 dark:text-gray-600 dark:hover:text-green-400`}
                  >
                    <ThumbsUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => handleFeedback(entry.id, 'poor')}
                    disabled={isInactive}
                    className={`p-0.5 rounded transition-colors ${isInactive ? 'opacity-30 cursor-not-allowed' : ''} text-gray-300 hover:text-red-500 dark:text-gray-600 dark:hover:text-red-400`}
                  >
                    <ThumbsDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
