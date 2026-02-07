/**
 * useMessageLoader.js - Hook for loading session messages from various sources
 *
 * Handles:
 * - Loading session messages from API with pagination
 * - Loading Cursor session messages from SQLite
 * - Managing loading states and pagination metadata
 */

import { useCallback, useRef } from 'react';
import { api, authenticatedFetch } from '../../../utils/api';
import { convertCursorMessages } from '../../../utils/cursorMessageConverter';

const MESSAGES_PER_PAGE = 100;

/**
 * Hook for loading session messages from API or Cursor
 * @param {Function} setTokenBudget - Function to set token budget from API response
 * @param {Object} paginationState - Pagination state management object
 * @param {Object} loadingState - Loading state management object
 * @returns {Object} Hook object with loading methods
 */
export function useMessageLoader(setTokenBudget, paginationState, loadingState) {
  const {
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    messagesOffsetRef
  } = paginationState;

  const {
    setIsLoadingSessionMessages,
    setIsLoadingMoreMessages
  } = loadingState;

  /**
   * Load session messages from API with pagination
   * @param {string} projectName - The project name
   * @param {string} sessionId - The session ID
   * @param {boolean} loadMore - Whether this is loading more messages (pagination)
   * @param {string} provider - The provider ('claude', 'cursor', 'codex')
   * @returns {Array} Array of loaded messages
   */
  const loadSessionMessages = useCallback(async (projectName, sessionId, loadMore = false, provider = 'claude') => {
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
      const response = await api.sessionMessages(projectName, sessionId, MESSAGES_PER_PAGE, currentOffset, provider);
      if (!response.ok) {
        throw new Error('Failed to load session messages');
      }
      const data = await response.json();

      // Extract token usage if present (Codex includes it in messages response)
      if (isInitialLoad && data.tokenUsage && setTokenBudget) {
        setTokenBudget(data.tokenUsage);
      }

      // Handle paginated response
      if (data.hasMore !== undefined) {
        setHasMoreMessages(data.hasMore);
        setTotalMessages(data.total);
        const newOffset = loadMore
          ? currentOffset + (data.messages?.length || 0)
          : (data.messages?.length || 0);
        messagesOffsetRef.current = newOffset;
        setMessagesOffset(newOffset);
        return data.messages || [];
      } else {
        // Backward compatibility for non-paginated response
        const messages = data.messages || [];
        setHasMoreMessages(false);
        setTotalMessages(messages.length);
        messagesOffsetRef.current = 0;
        return messages;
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
  }, [setTokenBudget, setMessagesOffset, setHasMoreMessages, setTotalMessages, messagesOffsetRef, setIsLoadingSessionMessages, setIsLoadingMoreMessages]);

  /**
   * Load Cursor session messages from SQLite via backend
   * @param {string} projectPath - The project path
   * @param {string} sessionId - The session ID
   * @returns {Array} Array of converted Cursor messages
   */
  const loadCursorSessionMessages = useCallback(async (projectPath, sessionId) => {
    if (!projectPath || !sessionId) return [];
    setIsLoadingSessionMessages(true);
    try {
      const url = `/api/cursor/sessions/${encodeURIComponent(sessionId)}?projectPath=${encodeURIComponent(projectPath)}`;
      const res = await authenticatedFetch(url);
      if (!res.ok) return [];
      const data = await res.json();
      const blobs = data?.session?.messages || [];

      // Use the extracted converter
      const converted = convertCursorMessages(projectPath, blobs);
      return converted;
    } catch (e) {
      console.error('Error loading Cursor session messages:', e);
      return [];
    } finally {
      setIsLoadingSessionMessages(false);
    }
  }, [setIsLoadingSessionMessages]);

  return {
    loadSessionMessages,
    loadCursorSessionMessages
  };
}