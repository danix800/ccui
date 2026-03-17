import React, { useEffect, useRef } from 'react';

import type { OutlineDetail, OutlineEntryDto } from '@shared/models/api/messages';

interface SessionOutlinePanelProps {
  visible: boolean;
  entries: OutlineEntryDto[];
  detail: OutlineDetail;
  onDetailChange: (detail: OutlineDetail) => void;
  onNavigate: (messageId: string) => void;
  isLoading?: boolean;
  loadedCount?: number;
  totalCount?: number;
  sessionId?: string | null;
}

const DETAIL_OPTIONS: { value: OutlineDetail; label: string }[] = [
  { value: 'user_only', label: 'User messages' },
  { value: 'with_reply', label: '+ Last reply' },
  { value: 'with_all_text', label: '+ All text' },
  { value: 'full', label: 'Full (incl. tools)' },
];

const SessionOutlinePanelInner: React.FC<SessionOutlinePanelProps> = ({
  visible,
  entries,
  detail,
  onDetailChange,
  onNavigate,
  isLoading,
  loadedCount,
  totalCount,
  sessionId,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const prevEntriesLengthRef = useRef(0);
  const prevSessionIdRef = useRef<string | null | undefined>(sessionId);

  // Reset tracking when session changes so the next entries load triggers scroll-to-bottom.
  // Without this, switching sessions replaces entries directly (old → new, never through []),
  // so the "wasEmpty" check would fail and the panel wouldn't scroll to bottom.
  useEffect(() => {
    if (sessionId !== prevSessionIdRef.current) {
      prevSessionIdRef.current = sessionId;
      prevEntriesLengthRef.current = 0;
    }
  }, [sessionId]);

  // Auto-scroll to bottom when entries first load for a session.
  useEffect(() => {
    const wasEmpty = prevEntriesLengthRef.current === 0;
    prevEntriesLengthRef.current = entries.length;

    if (wasEmpty && entries.length > 0 && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries]);

  if (!visible) return null;

  // Cap the displayed loaded count so it never exceeds the total
  const displayedLoaded =
    loadedCount != null && totalCount != null ? Math.min(loadedCount, totalCount) : loadedCount;

  return (
    <div className="w-72 flex-shrink-0 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-gray-700">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Outline</span>
        {totalCount != null && totalCount > 0 && (
          <span className="text-[10px] text-gray-400 dark:text-gray-500 tabular-nums">
            {displayedLoaded ?? '?'}/{totalCount}
          </span>
        )}
        <select
          value={detail}
          onChange={(e) => onDetailChange(e.target.value as OutlineDetail)}
          className="text-xs bg-transparent border border-gray-300 dark:border-gray-600 rounded px-1.5 py-0.5 text-gray-700 dark:text-gray-300 min-w-[8rem]"
        >
          {DETAIL_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Entry list */}
      <div ref={listRef} className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="p-4 text-center text-sm text-gray-400">Loading...</div>
        ) : entries.length === 0 ? (
          <div className="p-4 text-center text-sm text-gray-400">No entries</div>
        ) : (
          entries.map((entry) => (
            <button
              key={`${entry.id}-${entry.globalIndex}`}
              onClick={() => onNavigate(entry.id)}
              className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800 transition-colors"
            >
              <div className="flex items-center gap-1.5 mb-0.5">
                <span
                  className={`text-xs font-medium ${
                    entry.role === 'user'
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-green-600 dark:text-green-400'
                  }`}
                >
                  {entry.role === 'user' ? 'U' : 'A'}
                </span>
                {entry.messageType === 'tool_use' && (
                  <span className="text-[10px] px-1 py-0 rounded bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300">
                    {entry.toolName || 'tool'}
                  </span>
                )}
                {entry.messageType === 'thinking' && (
                  <span className="text-[10px] px-1 py-0 rounded bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300">
                    thinking
                  </span>
                )}
                <span className="text-[10px] text-gray-400 ml-auto">
                  {formatTime(entry.timestamp)}
                </span>
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2">
                {entry.content}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

function formatTime(timestamp: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const SessionOutlinePanel = React.memo(SessionOutlinePanelInner);
