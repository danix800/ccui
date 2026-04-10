import { useCallback, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useArchives');

export interface ArchivedSession {
  id: number;
  original_session_id: string;
  project_path: string;
  project_name: string | null;
  branch_name: string | null;
  provider: string;
  title: string | null;
  summary: string | null;
  model: string | null;
  message_count: number;
  created_at: string | null;
  last_activity: string | null;
  archived_at: string;
}

export interface ArchivedMessage {
  id: number;
  session_id: string;
  message_id: string | null;
  role: string | null;
  content: string | null;
  tool_calls: string | null;
  created_at: string | null;
}

export interface ArchiveSearchResult {
  session_id: string;
  message_id: string;
  role: string;
  content: string;
  snippet: string;
  session_title: string | null;
  project_path: string;
  archived_at: string;
}

export function useArchives() {
  const [sessions, setSessions] = useState<ArchivedSession[]>([]);
  const [total, setTotal] = useState(0);
  const [sessionsHasMore, setSessionsHasMore] = useState(false);
  const [isLoadingMoreSessions, setIsLoadingMoreSessions] = useState(false);
  const [selectedSession, setSelectedSession] = useState<ArchivedSession | null>(null);
  const [messages, setMessages] = useState<ArchivedMessage[]>([]);
  const [messagesTotalCount, setMessagesTotalCount] = useState(0);
  const [messagesHasMore, setMessagesHasMore] = useState(false);
  const [searchResults, setSearchResults] = useState<ArchiveSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchSessions = useCallback(async (projectPath?: string, limit = 20, offset = 0) => {
    setIsLoading(true);
    try {
      const response = await api.archives.list({ projectPath, limit, offset });
      if (response.ok) {
        const data = await response.json();
        setSessions(data.sessions);
        setTotal(data.total);
        setSessionsHasMore(offset + limit < data.total);
      }
    } catch (error) {
      log.error('Failed to fetch archived sessions', { err: error });
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadMoreSessions = useCallback(
    async (projectPath?: string, limit = 20) => {
      if (!sessionsHasMore || isLoadingMoreSessions) return;
      setIsLoadingMoreSessions(true);
      try {
        const response = await api.archives.list({ projectPath, limit, offset: sessions.length });
        if (response.ok) {
          const data = await response.json();
          setSessions((prev) => [...prev, ...data.sessions]);
          setTotal(data.total);
          setSessionsHasMore(sessions.length + data.sessions.length < data.total);
        }
      } catch (error) {
        log.error('Failed to load more sessions', { err: error });
      } finally {
        setIsLoadingMoreSessions(false);
      }
    },
    [sessionsHasMore, isLoadingMoreSessions, sessions.length]
  );

  const selectSession = useCallback(async (session: ArchivedSession) => {
    setSelectedSession(session);
    setIsLoadingMessages(true);
    setMessages([]);
    try {
      const response = await api.archives.get(session.original_session_id, {
        limit: 50,
        offset: 0,
      });
      if (response.ok) {
        const data = await response.json();
        setMessages(data.messages);
        setMessagesTotalCount(data.total);
        setMessagesHasMore(data.hasMore);
      }
    } catch (error) {
      log.error('Failed to fetch archived messages', { err: error });
    } finally {
      setIsLoadingMessages(false);
    }
  }, []);

  const loadMoreMessages = useCallback(async () => {
    if (!selectedSession || !messagesHasMore) return;
    setIsLoadingMessages(true);
    try {
      const response = await api.archives.get(selectedSession.original_session_id, {
        limit: 50,
        offset: messages.length,
      });
      if (response.ok) {
        const data = await response.json();
        setMessages((prev) => [...prev, ...data.messages]);
        setMessagesHasMore(data.hasMore);
      }
    } catch (error) {
      log.error('Failed to load more messages', { err: error });
    } finally {
      setIsLoadingMessages(false);
    }
  }, [selectedSession, messagesHasMore, messages.length]);

  const search = useCallback(async (query: string, projectPath?: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    setIsLoading(true);
    try {
      const response = await api.archives.search(query, projectPath);
      if (response.ok) {
        const data = await response.json();
        setSearchResults(data.results);
      }
    } catch (error) {
      log.error('Failed to search archives', { err: error });
    } finally {
      setIsLoading(false);
    }
  }, []);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      try {
        const response = await api.archives.delete(sessionId);
        if (response.ok) {
          setSessions((prev) => prev.filter((s) => s.original_session_id !== sessionId));
          setTotal((prev) => prev - 1);
          if (selectedSession?.original_session_id === sessionId) {
            setSelectedSession(null);
            setMessages([]);
          }
          return true;
        }
      } catch (error) {
        log.error('Failed to delete archived session', { err: error });
      }
      return false;
    },
    [selectedSession]
  );

  const clearSelection = useCallback(() => {
    setSelectedSession(null);
    setMessages([]);
    setMessagesTotalCount(0);
    setMessagesHasMore(false);
  }, []);

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    setSearchResults([]);
  }, []);

  return {
    sessions,
    total,
    sessionsHasMore,
    isLoadingMoreSessions,
    selectedSession,
    messages,
    messagesTotalCount,
    messagesHasMore,
    searchResults,
    isLoading,
    isLoadingMessages,
    searchQuery,
    setSearchQuery,
    fetchSessions,
    loadMoreSessions,
    selectSession,
    loadMoreMessages,
    search,
    deleteSession,
    clearSelection,
    clearSearch,
  };
}
