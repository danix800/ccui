import { useCallback, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useBookmarks');

export interface Bookmark {
  id: number;
  sessionId: string;
  messageId: string;
  createdAt: string;
}

/**
 * Props shape passed to BookmarksPopover.
 */
export interface BookmarkState {
  count: number;
  list: Bookmark[];
  chatMessages: Array<{ id?: string | number; content?: string | unknown }>;
  onNavigate: (messageId: string, messageIndex?: number) => void;
  onRemove: (messageId: string) => void;
}

interface UseBookmarksReturn {
  bookmarks: Set<string>;
  bookmarkList: Bookmark[];
  loading: boolean;
  toggling: Record<string, boolean>;
  fetchBookmarks: (sessionId: string) => Promise<void>;
  toggleBookmark: (sessionId: string, messageId: string) => Promise<void>;
}

export function useBookmarks(): UseBookmarksReturn {
  const [bookmarks, setBookmarks] = useState<Set<string>>(new Set());
  const [bookmarkList, setBookmarkList] = useState<Bookmark[]>([]);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState<Record<string, boolean>>({});

  const fetchBookmarks = useCallback(async (sessionId: string) => {
    setLoading(true);
    try {
      const res = await authenticatedFetch(`/api/bookmarks/${encodeURIComponent(sessionId)}`);
      if (res.ok) {
        const data = (await res.json()) as { success: boolean; bookmarks: Bookmark[] };
        if (data.success) {
          setBookmarkList(data.bookmarks);
          setBookmarks(new Set(data.bookmarks.map((b) => b.messageId)));
        }
      }
    } catch (error) {
      log.error('Failed to fetch bookmarks', { err: error });
    } finally {
      setLoading(false);
    }
  }, []);

  const toggleBookmark = useCallback(async (sessionId: string, messageId: string) => {
    setToggling((prev) => ({ ...prev, [messageId]: true }));
    try {
      const res = await authenticatedFetch(
        `/api/bookmarks/${encodeURIComponent(sessionId)}/${encodeURIComponent(messageId)}`,
        { method: 'POST' }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          success: boolean;
          action: 'added' | 'removed';
          bookmark: Bookmark | null;
        };
        if (data.success) {
          if (data.action === 'added' && data.bookmark) {
            const added = data.bookmark;
            setBookmarkList((prev) => [...prev, added]);
            setBookmarks((prev) => new Set([...prev, messageId]));
          } else if (data.action === 'removed') {
            setBookmarkList((prev) => prev.filter((b) => b.messageId !== messageId));
            setBookmarks((prev) => {
              const next = new Set(prev);
              next.delete(messageId);
              return next;
            });
          }
        }
      }
    } catch (error) {
      log.error('Failed to toggle bookmark', { err: error });
    } finally {
      setToggling((prev) => ({ ...prev, [messageId]: false }));
    }
  }, []);

  return { bookmarks, bookmarkList, loading, toggling, fetchBookmarks, toggleBookmark };
}
