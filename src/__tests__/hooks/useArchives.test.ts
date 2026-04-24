import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useArchives } from '@/hooks/useArchives';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockSession = {
  id: 1,
  original_session_id: 'session-abc',
  project_path: '/home/user/project',
  project_name: 'My Project',
  branch_name: 'main',
  provider: 'claude',
  title: 'Test Session',
  summary: 'A summary',
  model: 'claude-3',
  message_count: 10,
  created_at: '2024-01-01T00:00:00Z',
  last_activity: '2024-01-02T00:00:00Z',
  archived_at: '2024-01-03T00:00:00Z',
};

const mockMessage = {
  id: 1,
  session_id: 'session-abc',
  message_id: 'msg-1',
  role: 'user',
  content: 'Hello',
  tool_calls: null,
  created_at: '2024-01-01T00:00:00Z',
};

const mockSearchResult = {
  session_id: 'session-abc',
  message_id: 'msg-1',
  role: 'user',
  content: 'Hello world',
  snippet: 'Hello...',
  session_title: 'Test Session',
  project_path: '/home/user/project',
  archived_at: '2024-01-03T00:00:00Z',
};

const makeResponse = (data: unknown, ok = true) => ({
  ok,
  json: vi.fn().mockResolvedValue(data),
});

vi.mock('@/utils/api', () => ({
  api: {
    archives: {
      list: vi.fn(),
      get: vi.fn(),
      search: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

describe('useArchives', () => {
  let mockApi: {
    archives: {
      list: ReturnType<typeof vi.fn>;
      get: ReturnType<typeof vi.fn>;
      search: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(async () => {
    const { api } = await import('@/utils/api');
    mockApi = api as unknown as typeof mockApi;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('returns empty initial state', () => {
      const { result } = renderHook(() => useArchives());

      expect(result.current.sessions).toEqual([]);
      expect(result.current.total).toBe(0);
      expect(result.current.sessionsHasMore).toBe(false);
      expect(result.current.isLoadingMoreSessions).toBe(false);
      expect(result.current.selectedSession).toBeNull();
      expect(result.current.messages).toEqual([]);
      expect(result.current.messagesTotalCount).toBe(0);
      expect(result.current.messagesHasMore).toBe(false);
      expect(result.current.searchResults).toEqual([]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isLoadingMessages).toBe(false);
      expect(result.current.searchQuery).toBe('');
    });
  });

  describe('fetchSessions', () => {
    it('fetches sessions and updates state on success', async () => {
      mockApi.archives.list.mockResolvedValue(makeResponse({ sessions: [mockSession], total: 1 }));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions();
      });

      expect(result.current.sessions).toEqual([mockSession]);
      expect(result.current.total).toBe(1);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.sessionsHasMore).toBe(false);
    });

    it('sets sessionsHasMore when total > offset + limit', async () => {
      mockApi.archives.list.mockResolvedValue(
        makeResponse({ sessions: Array(20).fill(mockSession), total: 50 })
      );

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions(undefined, 20, 0);
      });

      expect(result.current.sessionsHasMore).toBe(true);
    });

    it('handles failed response gracefully', async () => {
      mockApi.archives.list.mockResolvedValue(makeResponse({}, false));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions();
      });

      expect(result.current.sessions).toEqual([]);
      expect(result.current.isLoading).toBe(false);
    });

    it('handles thrown error gracefully', async () => {
      mockApi.archives.list.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions();
      });

      expect(result.current.sessions).toEqual([]);
      expect(result.current.isLoading).toBe(false);
    });

    it('passes projectPath parameter', async () => {
      mockApi.archives.list.mockResolvedValue(makeResponse({ sessions: [], total: 0 }));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions('/some/path');
      });

      expect(mockApi.archives.list).toHaveBeenCalledWith(
        expect.objectContaining({ projectPath: '/some/path' })
      );
    });
  });

  describe('loadMoreSessions', () => {
    it('does nothing when sessionsHasMore is false', async () => {
      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.loadMoreSessions();
      });

      expect(mockApi.archives.list).not.toHaveBeenCalled();
    });

    it('loads more sessions when sessionsHasMore is true', async () => {
      // First, fetch to set initial sessions and hasMore=true
      mockApi.archives.list
        .mockResolvedValueOnce(makeResponse({ sessions: Array(20).fill(mockSession), total: 25 }))
        .mockResolvedValueOnce(makeResponse({ sessions: [{ ...mockSession, id: 21 }], total: 25 }));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions(undefined, 20, 0);
      });

      expect(result.current.sessionsHasMore).toBe(true);

      await act(async () => {
        await result.current.loadMoreSessions();
      });

      expect(result.current.sessions).toHaveLength(21);
      expect(result.current.isLoadingMoreSessions).toBe(false);
    });

    it('handles error when loading more sessions', async () => {
      mockApi.archives.list
        .mockResolvedValueOnce(makeResponse({ sessions: Array(20).fill(mockSession), total: 25 }))
        .mockRejectedValueOnce(new Error('Load error'));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions(undefined, 20, 0);
      });

      await act(async () => {
        await result.current.loadMoreSessions();
      });

      expect(result.current.isLoadingMoreSessions).toBe(false);
    });
  });

  describe('selectSession', () => {
    it('sets selectedSession and fetches messages', async () => {
      mockApi.archives.get.mockResolvedValue(
        makeResponse({ messages: [mockMessage], total: 1, hasMore: false })
      );

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.selectSession(mockSession);
      });

      expect(result.current.selectedSession).toEqual(mockSession);
      expect(result.current.messages).toEqual([mockMessage]);
      expect(result.current.messagesTotalCount).toBe(1);
      expect(result.current.messagesHasMore).toBe(false);
      expect(result.current.isLoadingMessages).toBe(false);
    });

    it('clears messages before loading new session', async () => {
      // First set some messages
      mockApi.archives.get.mockResolvedValue(
        makeResponse({ messages: [mockMessage], total: 1, hasMore: false })
      );

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.selectSession(mockSession);
      });

      expect(result.current.messages).toHaveLength(1);

      // Select another session - messages should be cleared then reloaded
      mockApi.archives.get.mockResolvedValue(
        makeResponse({ messages: [], total: 0, hasMore: false })
      );

      await act(async () => {
        await result.current.selectSession({
          ...mockSession,
          id: 2,
          original_session_id: 'sess-2',
        });
      });

      expect(result.current.messages).toEqual([]);
    });

    it('handles error when fetching messages', async () => {
      mockApi.archives.get.mockRejectedValue(new Error('Fetch error'));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.selectSession(mockSession);
      });

      expect(result.current.selectedSession).toEqual(mockSession);
      expect(result.current.isLoadingMessages).toBe(false);
    });
  });

  describe('loadMoreMessages', () => {
    it('does nothing when no session selected', async () => {
      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.loadMoreMessages();
      });

      expect(mockApi.archives.get).not.toHaveBeenCalled();
    });

    it('does nothing when messagesHasMore is false', async () => {
      mockApi.archives.get.mockResolvedValue(
        makeResponse({ messages: [mockMessage], total: 1, hasMore: false })
      );

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.selectSession(mockSession);
      });

      vi.clearAllMocks();

      await act(async () => {
        await result.current.loadMoreMessages();
      });

      expect(mockApi.archives.get).not.toHaveBeenCalled();
    });

    it('appends messages when hasMore is true', async () => {
      const msg2 = { ...mockMessage, id: 2, message_id: 'msg-2' };

      mockApi.archives.get
        .mockResolvedValueOnce(makeResponse({ messages: [mockMessage], total: 2, hasMore: true }))
        .mockResolvedValueOnce(makeResponse({ messages: [msg2], total: 2, hasMore: false }));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.selectSession(mockSession);
      });

      expect(result.current.messagesHasMore).toBe(true);

      await act(async () => {
        await result.current.loadMoreMessages();
      });

      expect(result.current.messages).toHaveLength(2);
      expect(result.current.messagesHasMore).toBe(false);
    });
  });

  describe('search', () => {
    it('clears results for empty query', async () => {
      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.search('');
      });

      expect(result.current.searchResults).toEqual([]);
      expect(mockApi.archives.search).not.toHaveBeenCalled();
    });

    it('clears results for whitespace-only query', async () => {
      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.search('   ');
      });

      expect(result.current.searchResults).toEqual([]);
      expect(mockApi.archives.search).not.toHaveBeenCalled();
    });

    it('fetches search results for valid query', async () => {
      mockApi.archives.search.mockResolvedValue(makeResponse({ results: [mockSearchResult] }));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.search('hello');
      });

      expect(result.current.searchResults).toEqual([mockSearchResult]);
      expect(result.current.isLoading).toBe(false);
    });

    it('handles failed search response', async () => {
      mockApi.archives.search.mockResolvedValue(makeResponse({}, false));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.search('hello');
      });

      expect(result.current.searchResults).toEqual([]);
      expect(result.current.isLoading).toBe(false);
    });

    it('handles search error', async () => {
      mockApi.archives.search.mockRejectedValue(new Error('Search error'));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.search('hello');
      });

      expect(result.current.isLoading).toBe(false);
    });
  });

  describe('deleteSession', () => {
    it('removes session from list on success', async () => {
      mockApi.archives.list.mockResolvedValue(makeResponse({ sessions: [mockSession], total: 1 }));
      mockApi.archives.delete.mockResolvedValue(makeResponse({}, true));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions();
      });

      expect(result.current.sessions).toHaveLength(1);

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteSession('session-abc');
      });

      expect(success).toBe(true);
      expect(result.current.sessions).toHaveLength(0);
      expect(result.current.total).toBe(0);
    });

    it('clears selectedSession when deleted session was selected', async () => {
      mockApi.archives.list.mockResolvedValue(makeResponse({ sessions: [mockSession], total: 1 }));
      mockApi.archives.get.mockResolvedValue(
        makeResponse({ messages: [mockMessage], total: 1, hasMore: false })
      );
      mockApi.archives.delete.mockResolvedValue(makeResponse({}, true));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.fetchSessions();
        await result.current.selectSession(mockSession);
      });

      expect(result.current.selectedSession).toEqual(mockSession);

      await act(async () => {
        await result.current.deleteSession('session-abc');
      });

      expect(result.current.selectedSession).toBeNull();
      expect(result.current.messages).toEqual([]);
    });

    it('returns false on failed delete', async () => {
      mockApi.archives.delete.mockResolvedValue(makeResponse({}, false));

      const { result } = renderHook(() => useArchives());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteSession('session-abc');
      });

      expect(success).toBe(false);
    });

    it('returns false on error', async () => {
      mockApi.archives.delete.mockRejectedValue(new Error('Delete error'));

      const { result } = renderHook(() => useArchives());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteSession('session-abc');
      });

      expect(success).toBe(false);
    });
  });

  describe('clearSelection', () => {
    it('clears selectedSession and messages', async () => {
      mockApi.archives.get.mockResolvedValue(
        makeResponse({ messages: [mockMessage], total: 1, hasMore: true })
      );

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.selectSession(mockSession);
      });

      act(() => {
        result.current.clearSelection();
      });

      expect(result.current.selectedSession).toBeNull();
      expect(result.current.messages).toEqual([]);
      expect(result.current.messagesTotalCount).toBe(0);
      expect(result.current.messagesHasMore).toBe(false);
    });
  });

  describe('clearSearch', () => {
    it('clears searchQuery and searchResults', async () => {
      mockApi.archives.search.mockResolvedValue(makeResponse({ results: [mockSearchResult] }));

      const { result } = renderHook(() => useArchives());

      await act(async () => {
        await result.current.search('hello');
      });

      expect(result.current.searchResults).toHaveLength(1);

      act(() => {
        result.current.setSearchQuery('hello');
        result.current.clearSearch();
      });

      expect(result.current.searchQuery).toBe('');
      expect(result.current.searchResults).toEqual([]);
    });
  });

  describe('setSearchQuery', () => {
    it('updates searchQuery', () => {
      const { result } = renderHook(() => useArchives());

      act(() => {
        result.current.setSearchQuery('my query');
      });

      expect(result.current.searchQuery).toBe('my query');
    });
  });
});
