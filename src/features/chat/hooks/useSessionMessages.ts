/**
 * useSessionMessages.ts - Hook for managing session message loading and conversion
 *
 * Handles:
 * - Managing loading states and pagination metadata
 * - Coordinating between message loading and conversion
 */

import { useState, useRef, useMemo } from 'react';

import { useMessageLoader } from '@/features/chat/hooks/useMessageLoader';
import {
  convertSessionMessages,
  filterActiveBranch,
  type ConvertedMessage,
  type RawMessage,
} from '@/utils/messageConverter';

import type { TokenBudget } from '@/features/chat/types';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

interface UseSessionMessagesReturn {
  // State
  sessionMessages: RawMessage[];
  setSessionMessages: React.Dispatch<React.SetStateAction<RawMessage[]>>;
  isLoadingSessionMessages: boolean;
  isLoadingMoreMessages: boolean;
  messagesOffset: number;
  messagesOffsetRef: MutableRefObject<number>;
  hasMoreMessages: boolean;
  totalMessages: number;
  convertedMessages: ConvertedMessage[];

  // Methods
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<RawMessage[]>;
  loadCursorSessionMessages: (projectPath: string, sessionId: string) => Promise<RawMessage[]>;
  convertSessionMessages: typeof convertSessionMessages;

  // Setters for external use
  setIsLoadingSessionMessages: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLoadingMoreMessages: React.Dispatch<React.SetStateAction<boolean>>;
  setMessagesOffset: React.Dispatch<React.SetStateAction<number>>;
  setHasMoreMessages: React.Dispatch<React.SetStateAction<boolean>>;
  setTotalMessages: React.Dispatch<React.SetStateAction<number>>;
}

/**
 * Hook for managing session messages with pagination and conversion
 * @param setTokenBudget - Function to set token budget from API response
 * @returns Hook object with state and methods
 */
export function useSessionMessages(
  setTokenBudget: Dispatch<SetStateAction<TokenBudget>>
): UseSessionMessagesReturn {
  const [sessionMessages, setSessionMessages] = useState<RawMessage[]>([]);
  const [isLoadingSessionMessages, setIsLoadingSessionMessages] = useState<boolean>(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState<boolean>(false);
  const [messagesOffset, setMessagesOffset] = useState<number>(0);
  const messagesOffsetRef = useRef<number>(0); // Ref to track offset for stable callback
  const [hasMoreMessages, setHasMoreMessages] = useState<boolean>(false);
  const [totalMessages, setTotalMessages] = useState<number>(0);

  // Create pagination and loading state objects for the message loader
  const paginationState = {
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    messagesOffsetRef,
  };

  const loadingState = {
    setIsLoadingSessionMessages,
    setIsLoadingMoreMessages,
  };

  // Use the extracted message loader hook
  const { loadSessionMessages, loadCursorSessionMessages } = useMessageLoader(
    setTokenBudget,
    paginationState,
    loadingState
  );

  // Memoize expensive convertSessionMessages operation.
  // Filter to active branch first — rewind creates forks in the JSONL
  // where abandoned entries share a parentUuid with the new branch.
  // sessionMessages retains ALL entries (for future tree/outline features).
  const convertedMessages = useMemo(() => {
    const activeBranch = filterActiveBranch(sessionMessages);
    return convertSessionMessages(activeBranch, sessionMessages);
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
    setTotalMessages,
  };
}
