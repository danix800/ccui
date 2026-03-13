import React from 'react';

import type { OutlineDetail, OutlineEntryDto } from '@shared/models/api/messages';

interface SessionOutlinePanelProps {
  visible: boolean;
  entries: OutlineEntryDto[];
  detail: OutlineDetail;
  onDetailChange: (detail: OutlineDetail) => void;
  onNavigate: (messageId: string) => void;
  onClose: () => void;
  isLoading?: boolean;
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
  onClose,
  isLoading,
}) => {
  if (!visible) return null;

  return (
    <div className="absolute right-0 top-0 bottom-0 w-72 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 shadow-lg z-20 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-gray-700">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Outline</span>
        <div className="flex items-center gap-2">
          <select
            value={detail}
            onChange={(e) => onDetailChange(e.target.value as OutlineDetail)}
            className="text-xs bg-transparent border border-gray-300 dark:border-gray-600 rounded px-1 py-0.5 text-gray-700 dark:text-gray-300"
          >
            {DETAIL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Entry list */}
      <div className="flex-1 overflow-y-auto">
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
