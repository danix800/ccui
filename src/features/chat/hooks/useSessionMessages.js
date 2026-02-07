/**
 * useSessionMessages.js - Hook for managing session message loading and conversion
 *
 * Handles:
 * - Managing loading states and pagination metadata
 * - Coordinating between message loading and conversion
 */

import { useState, useRef, useMemo } from 'react';
import { convertSessionMessages } from '../../../utils/messageConverter';
import { useMessageLoader } from './useMessageLoader';

/**
 * Hook for managing session messages with pagination and conversion
 * @param {Function} setTokenBudget - Function to set token budget from API response
 * @returns {Object} Hook object with state and methods
 */
export function useSessionMessages(setTokenBudget) {
  const [sessionMessages, setSessionMessages] = useState([]);
  const [isLoadingSessionMessages, setIsLoadingSessionMessages] = useState(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState(false);
  const [messagesOffset, setMessagesOffset] = useState(0);
  const messagesOffsetRef = useRef(0);  // Ref to track offset for stable callback
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [totalMessages, setTotalMessages] = useState(0);

  // Create pagination and loading state objects for the message loader
  const paginationState = {
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    messagesOffsetRef
  };

  const loadingState = {
    setIsLoadingSessionMessages,
    setIsLoadingMoreMessages
  };

  // Use the extracted message loader hook
  const { loadSessionMessages, loadCursorSessionMessages } = useMessageLoader(
    setTokenBudget,
    paginationState,
    loadingState
  );

  // Memoize expensive convertSessionMessages operation
  const convertedMessages = useMemo(() => {
    return convertSessionMessages(sessionMessages);
  }, [sessionMessages]);

  return {
    // State
    sessionMessages,
    setSessionMessages,
    isLoadingSessionMessages,
    isLoadingMoreMessages,
    messagesOffset,
    messagesOffsetRef,
    hasMoreMessages,
    totalMessages,
    convertedMessages,

    // Methods
    loadSessionMessages,
    loadCursorSessionMessages,
    convertSessionMessages, // Keep for backward compatibility

    // Setters for external use
    setIsLoadingSessionMessages,
    setIsLoadingMoreMessages,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages
  };
}