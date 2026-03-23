import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { RawEntryCard } from '@/features/chat/components/OutlineRaw/RawEntryCard';
import { RawFilterBar } from '@/features/chat/components/OutlineRaw/RawFilterBar';

import type { RawOutlineResponse } from '@shared/models/api/messages';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface FetchOptions {
  file?: string;
  offset?: number;
}

export interface RawJsonlViewHandle {
  expandAll: () => void;
  collapseAll: () => void;
}

interface RawJsonlViewProps {
  data: RawOutlineResponse | null;
  isLoading: boolean;
  onFetch: (options: FetchOptions) => void;
  onLoadMore?: () => void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SCROLL_THRESHOLD = 200;
const HIGHLIGHT_DURATION_MS = 2000;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const RawJsonlView = React.memo(
  React.forwardRef<RawJsonlViewHandle, RawJsonlViewProps>(function RawJsonlView(
    { data, isLoading, onFetch, onLoadMore },
    ref
  ) {
    const [expandedIndices, setExpandedIndices] = useState<Set<number>>(new Set());
    const [highlightedIndex, setHighlightedIndex] = useState<number | null>(null);
    const [activeTypes, setActiveTypes] = useState<Set<string>>(new Set());

    const scrollRef = useRef<HTMLDivElement>(null);
    const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Sync activeTypes when data changes
    useEffect(() => {
      if (!data) return;
      setActiveTypes(new Set(data.availableTypes));
    }, [data]);

    // Cleanup highlight timer on unmount
    useEffect(() => {
      return () => {
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      };
    }, []);

    // Expose expand/collapse all to parent via ref
    useImperativeHandle(
      ref,
      () => ({
        expandAll: () => {
          if (!data) return;
          const allIndices = new Set(data.entries.map((e) => e.globalIndex));
          setExpandedIndices(allIndices);
        },
        collapseAll: () => {
          setExpandedIndices(new Set());
        },
      }),
      [data]
    );

    // ------ Filtering ------

    const filteredEntries = useMemo(() => {
      if (!data) return [];
      return data.entries.filter((e) => activeTypes.has(e.type));
    }, [data, activeTypes]);

    // ------ Filter bar callbacks ------

    const handleToggleType = useCallback((type: string) => {
      setActiveTypes((prev) => {
        const next = new Set(prev);
        if (next.has(type)) {
          next.delete(type);
        } else {
          next.add(type);
        }
        return next;
      });
    }, []);

    const handleSelectAll = useCallback(() => {
      if (data) setActiveTypes(new Set(data.availableTypes));
    }, [data]);

    const handleClearAll = useCallback(() => {
      setActiveTypes(new Set());
    }, []);

    // ------ Expand / Collapse ------

    const toggleExpand = useCallback((index: number) => {
      setExpandedIndices((prev) => {
        const next = new Set(prev);
        if (next.has(index)) {
          next.delete(index);
        } else {
          next.add(index);
        }
        return next;
      });
    }, []);

    // ------ Jump to index ------

    const jumpToIndex = useCallback(
      (globalIndex: number) => {
        // Check if index is in loaded entries
        const found = data?.entries.some((e) => e.globalIndex === globalIndex);

        if (!found) {
          // Refetch with offset near target
          onFetch({ offset: Math.max(0, globalIndex - 10) });
          return;
        }

        // Expand target
        setExpandedIndices((prev) => new Set(prev).add(globalIndex));

        // Highlight
        setHighlightedIndex(globalIndex);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          setHighlightedIndex(null);
        }, HIGHLIGHT_DURATION_MS);

        // Scroll into view
        requestAnimationFrame(() => {
          const el = scrollRef.current?.querySelector(`[data-raw-index="${globalIndex}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      },
      [data, onFetch]
    );

    // ------ Infinite scroll ------

    const handleScroll = useCallback(() => {
      const el = scrollRef.current;
      if (!el || !data?.hasMore || isLoading || !onLoadMore) return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD) {
        onLoadMore();
      }
    }, [data?.hasMore, isLoading, onLoadMore]);

    // ------ Render ------

    if (!data && !isLoading) {
      return (
        <div className="flex items-center justify-center h-full text-gray-500 dark:text-gray-400 text-xs">
          No raw JSONL data loaded.
        </div>
      );
    }

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* Filter bar */}
        {data && data.availableTypes.length > 0 && (
          <div className="px-2 flex-shrink-0">
            <RawFilterBar
              availableTypes={data.availableTypes}
              activeTypes={activeTypes}
              onToggleType={handleToggleType}
              onSelectAll={handleSelectAll}
              onClearAll={handleClearAll}
            />
          </div>
        )}

        {/* Entry list */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 space-y-1"
        >
          {filteredEntries.map((entry, i) => (
            <RawEntryCard
              key={`${entry.globalIndex}-${i}`}
              entry={entry}
              isExpanded={expandedIndices.has(entry.globalIndex)}
              isHighlighted={highlightedIndex === entry.globalIndex}
              onToggleExpand={() => toggleExpand(entry.globalIndex)}
              onJumpToIndex={jumpToIndex}
            />
          ))}

          {isLoading && (
            <div className="text-center text-gray-400 dark:text-gray-500 text-[10px] py-2">
              Loading…
            </div>
          )}
        </div>
      </div>
    );
  })
);
