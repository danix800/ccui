/**
 * useMessageLoader.ts - Hook for loading session messages from various sources
 *
 * Handles:
 * - Loading session messages from API with pagination
 * - Loading Cursor session messages from SQLite
 * - Managing loading states and pagination metadata
 */

import { useCallback } from 'react';

import { api, authenticatedFetch } from '../../../utils/api';
import { convertCursorMessages } from '../../../utils/cursorMessageConverter';

import type { RawMessage } from '../../../utils/messageConverter';
import type { MutableRefObject } from 'react';

const MESSAGES_PER_PAGE = 100;

interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  [key: string]: any;
}

interface PaginationState {
  setMessagesOffset: (offset: number) => void;
  setHasMoreMessages: (hasMore: boolean) => void;
  setTotalMessages: (total: number) => void;
  messagesOffsetRef: MutableRefObject<number>;
}

interface LoadingState {
  setIsLoadingSessionMessages: (loading: boolean) => void;
  setIsLoadingMoreMessages: (loading: boolean) => void;
}

interface ApiMessage {
  id: string;
  role: string;
  content: any;
  created_at?: string;
  [key: string]: any;
}

interface SessionMessagesResponse {
  messages?: ApiMessage[];
  hasMore?: boolean;
  total?: number;
  tokenUsage?: TokenUsage;
}

interface CursorSession {
  messages?: any[];
}

interface CursorSessionResponse {
  session?: CursorSession;
}

/**
 * Hook for loading session messages from API or Cursor
 * @param setTokenBudget - Function to set token budget from API response
 * @param paginationState - Pagination state management object
 * @param loadingState - Loading state management object
 * @returns Hook object with loading methods
 */
export function useMessageLoader(
  setTokenBudget: ((tokenUsage: TokenUsage) => void) | null,
  paginationState: PaginationState,
  loadingState: LoadingState
) {
  const { setMessagesOffset, setHasMoreMessages, setTotalMessages, messagesOffsetRef } =
    paginationState;

  const { setIsLoadingSessionMessages, setIsLoadingMoreMessages } = loadingState;

  /**
   * Load session messages from API with pagination
   * @param projectName - The project name
   * @param sessionId - The session ID
   * @param loadMore - Whether this is loading more messages (pagination)
   * @param provider - The provider ('claude', 'cursor', 'codex')
   * @returns Array of loaded messages
   */
  const loadSessionMessages = useCallback(
    async (
      projectName: string,
      sessionId: string,
      loadMore: boolean = false,
      provider: string = 'claude'
    ): Promise<RawMessage[]> => {
      if (!projectName || !sessionId) return [];

      const isInitialLoad = !loadMore;
      if (isInitialLoad) {
        setIsLoadingSessionMessages(true);
      } else {
        setIsLoadingMoreMessages(true);
      }

      try {
        // For initial load, always use offset 0; for loadMore, use current offset from ref
        const currentOffset = loadMore ? messagesOffsetRef.current : 0;
        const response = await api.sessionMessages(
          projectName,
          sessionId,
          MESSAGES_PER_PAGE,
          currentOffset,
          provider
        );
        if (!response.ok) {
          throw new Error('Failed to load session messages');
        }
        const data: SessionMessagesResponse = await response.json();

        // Extract token usage if present (Codex includes it in messages response)
        if (isInitialLoad && data.tokenUsage && setTokenBudget) {
          setTokenBudget(data.tokenUsage);
        }

        // Handle paginated response
        if (data.hasMore !== undefined) {
          setHasMoreMessages(data.hasMore);
          setTotalMessages(data.total || 0);
          const newOffset = loadMore
            ? currentOffset + (data.messages?.length || 0)
            : data.messages?.length || 0;
          messagesOffsetRef.current = newOffset;
          setMessagesOffset(newOffset);
          // Transform messages to include required domain fields
          const transformedMessages = (data.messages || []).map((msg) => ({
            ...msg,
            session_id: sessionId,
            project_path: projectName,
            created_at: msg.created_at || new Date().toISOString(),
          }));
          return transformedMessages as RawMessage[];
        } else {
          // Backward compatibility for non-paginated response
          const messages = data.messages || [];
          setHasMoreMessages(false);
          setTotalMessages(messages.length);
          messagesOffsetRef.current = 0;
          // Transform messages to include required domain fields
          const transformedMessages = messages.map((msg) => ({
            ...msg,
            session_id: sessionId,
            project_path: projectName,
            created_at: msg.created_at || new Date().toISOString(),
          }));
          return transformedMessages as RawMessage[];
        }
      } catch (error) {
        console.error('Error loading session messages:', error);
        return [];
      } finally {
        if (isInitialLoad) {
          setIsLoadingSessionMessages(false);
        } else {
          setIsLoadingMoreMessages(false);
        }
      }
    },
    [
      setTokenBudget,
      setMessagesOffset,
      setHasMoreMessages,
      setTotalMessages,
      messagesOffsetRef,
      setIsLoadingSessionMessages,
      setIsLoadingMoreMessages,
    ]
  );

  /**
   * Load Cursor session messages from SQLite via backend
   * @param projectPath - The project path
   * @param sessionId - The session ID
   * @returns Array of converted Cursor messages
   */
  const loadCursorSessionMessages = useCallback(
    async (projectPath: string, sessionId: string): Promise<RawMessage[]> => {
      if (!projectPath || !sessionId) return [];
      setIsLoadingSessionMessages(true);
      try {
        const url = `/api/cursor/sessions/${encodeURIComponent(sessionId)}?projectPath=${encodeURIComponent(projectPath)}`;
        const res = await authenticatedFetch(url);
        if (!res.ok) return [];
        const data: CursorSessionResponse = await res.json();
        const blobs = data?.session?.messages || [];

        // Use the extracted converter
        const converted = convertCursorMessages(projectPath, blobs);
        // Transform to include required domain fields
        const transformedMessages = (converted as unknown as RawMessage[]).map((msg) => ({
          ...msg,
          session_id: sessionId,
          project_path: projectPath,
          created_at: msg.timestamp || new Date().toISOString(),
        }));
        return transformedMessages as RawMessage[];
      } catch (e) {
        console.error('Error loading Cursor session messages:', e);
        return [];
      } finally {
        setIsLoadingSessionMessages(false);
      }
    },
    [setIsLoadingSessionMessages]
  );

  return {
    loadSessionMessages,
    loadCursorSessionMessages,
  };
}
