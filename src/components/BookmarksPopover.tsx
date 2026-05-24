import { Bookmark, X } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { Bookmark as BookmarkType } from '@/hooks/useBookmarks';

interface BookmarksPopoverProps {
  bookmarks: BookmarkType[];
  /** All chat messages currently loaded, for extracting preview text */
  chatMessages: Array<{ id?: string | number; content?: string | unknown }>;
  onNavigate: (messageId: string, messageIndex?: number) => void;
  onRemove: (messageId: string) => void;
  onClose: () => void;
}

function getMessagePreview(
  messageId: string,
  chatMessages: BookmarksPopoverProps['chatMessages']
): { text: string; index: number; notLoaded: boolean } {
  for (let i = 0; i < chatMessages.length; i++) {
    const msg = chatMessages[i];
    if (String(msg.id ?? '') === messageId) {
      let text = '';
      if (typeof msg.content === 'string') {
        text = msg.content;
      } else if (Array.isArray(msg.content)) {
        // ContentBlock array — find first text block
        for (const block of msg.content) {
          if (typeof block === 'object' && block !== null && 'text' in block) {
            text = String((block as { text: string }).text);
            break;
          }
        }
      }
      // Strip markdown formatting and truncate
      text = text.replace(/[#*`_~>[\]]/g, '').trim();
      if (text.length > 80) text = text.slice(0, 80) + '…';
      return { text: text || '(empty message)', index: i, notLoaded: false };
    }
  }
  return { text: '消息未加载', index: -1, notLoaded: true };
}

const BookmarksPopover: React.FC<BookmarksPopoverProps> = ({
  bookmarks,
  chatMessages,
  onNavigate,
  onRemove,
  onClose,
}) => {
  const { t } = useTranslation();
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      ref={popoverRef}
      className="absolute top-full right-0 mt-1 z-50 w-80 max-h-96 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg"
    >
      {/* Header */}
      <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2 flex items-center justify-between">
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          {t('bookmarks.title', '收藏')} ({bookmarks.length})
        </span>
        <button
          onClick={onClose}
          className="p-0.5 rounded text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* List */}
      {bookmarks.length === 0 ? (
        <div className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          {t('bookmarks.empty', '暂无收藏')}
        </div>
      ) : (
        <div className="py-1">
          {bookmarks.map((bm) => {
            const { text, index, notLoaded } = getMessagePreview(bm.messageId, chatMessages);
            return (
              <div
                key={bm.id}
                className="group/bm flex items-start gap-2 px-3 py-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                onClick={() => {
                  onNavigate(bm.messageId, index >= 0 ? index : undefined);
                  onClose();
                }}
              >
                <Bookmark className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-blue-500" />
                <div className="flex-1 min-w-0">
                  <p
                    className={
                      notLoaded
                        ? 'text-sm text-gray-400 dark:text-gray-500 italic truncate'
                        : 'text-sm text-gray-900 dark:text-gray-100 truncate'
                    }
                  >
                    {text}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                    {new Date(bm.createdAt).toLocaleTimeString()}
                  </p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(bm.messageId);
                  }}
                  className="p-0.5 rounded opacity-0 group-hover/bm:opacity-100 text-gray-400 hover:text-red-500 transition-opacity"
                  title={t('bookmarks.remove', 'Remove bookmark')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default BookmarksPopover;
