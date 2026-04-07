/**
 * useMessageLoader.ts - Hook for loading session messages from various sources
 *
 * Handles:
 * - Loading session messages from API with pagination
 * - Loading Cursor session messages from SQLite
 * - Managing loading states and pagination metadata
 */

import { useCallback } from 'react';

import { api, authenticatedFetch } from '@/utils/api';
import { convertCursorMessages } from '@/utils/cursorMessageConverter';
import { createLogger } from '@/utils/logger';
import {
  CursorSessionDetailResponseSchema,
  SessionMessagesResponseDtoSchema,
} from '@shared/models';

import type { TokenBudget } from '@/features/chat/types';
import type { RawMessage } from '@/utils/messageConverter';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

const log = createLogger('useMessageLoader');

const MESSAGES_PER_PAGE = 10000;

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

function normalizeTokenBudget(value: unknown): TokenBudget {
  if (!value || typeof value !== 'object') return null;
  return value as TokenBudget;
}

/**
 * Hook for loading session messages from API or Cursor
 * @param setTokenBudget - Function to set token budget from API response
 * @param paginationState - Pagination state management object
 * @param loadingState - Loading state management object
 * @returns Hook object with loading methods
 */
export function useMessageLoader(
  setTokenBudget: Dispatch<SetStateAction<TokenBudget>> | null,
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
        const raw = await response.json();
        const parsed = SessionMessagesResponseDtoSchema.safeParse(raw);
        if (!parsed.success) {
          log.error('invalid session messages response', { err: parsed.error });
          return [];
        }
        const data = parsed.data;

        // Extract token usage if present (Codex includes it in messages response)
        if (isInitialLoad && data.tokenUsage && setTokenBudget) {
          setTokenBudget(normalizeTokenBudget(data.tokenUsage));
        }

        // Handle paginated response
        if (data.hasMore !== undefined) {
          setHasMoreMessages(data.hasMore);
          setTotalMessages(data.total || 0);
          // Use paginatedMainCount (number of main messages in this page) for
          // offset tracking. The full messages array may include sidechain &
          // extra parent entries that are NOT part of the pagination window;
          // counting them would inflate the offset and break subsequent pages.
          const pageMainCount = data.paginatedMainCount ?? data.messages.length;
          const newOffset = loadMore ? currentOffset + pageMainCount : pageMainCount;
          messagesOffsetRef.current = newOffset;
          setMessagesOffset(newOffset);
          return data.messages;
        } else {
          // Backward compatibility for non-paginated response
          const messages = data.messages;
          setHasMoreMessages(false);
          setTotalMessages(messages.length);
          messagesOffsetRef.current = 0;
          return messages;
        }
      } catch (error) {
        log.error('error loading session messages', { err: error });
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
        const raw = await res.json();
        const parsed = CursorSessionDetailResponseSchema.safeParse(raw);
        if (!parsed.success) {
          log.error('invalid cursor session response', { err: parsed.error });
          return [];
        }
        const blobs = parsed.data.session.messages || [];

        // Use the extracted converter
        const converted = convertCursorMessages(projectPath, blobs);
        return converted as unknown as RawMessage[];
      } catch (e) {
        log.error('error loading cursor session messages', { err: e });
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
