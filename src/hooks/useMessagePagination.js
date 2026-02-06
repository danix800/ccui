/**
 * Custom hook to manage message pagination state and operations
 * Extracted from useSessionLoader.js to separate concerns
 */
export function useMessagePagination({
  messagesOffsetRef,
  setMessagesOffset,
  setHasMoreMessages,
  setTotalMessages
}) {
  const MESSAGES_PER_PAGE = 100;

  const resetPagination = () => {
    messagesOffsetRef.current = 0;
    setMessagesOffset(0);
    setHasMoreMessages(false);
    setTotalMessages(0);
  };

  const shouldPreservePagination = () => {
    const currentOffset = messagesOffsetRef.current;
    return currentOffset > MESSAGES_PER_PAGE;
  };

  const getCurrentOffset = () => {
    return messagesOffsetRef.current;
  };

  return {
    MESSAGES_PER_PAGE,
    resetPagination,
    shouldPreservePagination,
    getCurrentOffset
  };
}