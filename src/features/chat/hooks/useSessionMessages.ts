/**
 * useSessionMessages.ts - Hook for managing session message loading and conversion
 *
 * Handles:
 * - Managing loading states and pagination metadata
 * - Coordinating between message loading and conversion
 */

import { useState, useRef, useMemo } from 'react';

import { convertSessionMessages } from '../../../utils/messageConverter';

import { useMessageLoader } from './useMessageLoader';

import type { MutableRefObject } from 'react';

interface Message {
  id: string;
  role: string;
  content: any;
  [key: string]: any;
}

interface TokenBudget {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  [key: string]: any;
}

interface UseSessionMessagesReturn {
  // State
  sessionMessages: Message[];
  setSessionMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  isLoadingSessionMessages: boolean;
  isLoadingMoreMessages: boolean;
  messagesOffset: number;
  messagesOffsetRef: MutableRefObject<number>;
  hasMoreMessages: boolean;
  totalMessages: number;
  convertedMessages: any[];

  // Methods
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<Message[]>;
  loadCursorSessionMessages: (projectPath: string, sessionId: string) => Promise<Message[]>;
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
  setTokenBudget: ((tokenBudget: TokenBudget) => void) | null
): UseSessionMessagesReturn {
  const [sessionMessages, setSessionMessages] = useState<Message[]>([]);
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

  // Memoize expensive convertSessionMessages operation
  const convertedMessages = useMemo(() => {
    return convertSessionMessages(sessionMessages as any);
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
