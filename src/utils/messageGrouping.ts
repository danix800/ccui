/**
 * Message grouping utilities
 */

/**
 * Message interface for grouping
 */
export interface GroupingMessage {
  type: 'assistant' | 'user' | 'tool' | 'error' | string;
}

/**
 * Utility function to determine if messages should be grouped together
 * @param prevMessage - Previous message in the chat
 * @param message - Current message
 * @returns Whether messages should be grouped
 */
export function shouldGroupMessages(
  prevMessage: GroupingMessage | null | undefined,
  message: GroupingMessage
): boolean {
  return !!(
    prevMessage &&
    prevMessage.type === message.type &&
    (prevMessage.type === 'assistant' ||
      prevMessage.type === 'user' ||
      prevMessage.type === 'tool' ||
      prevMessage.type === 'error')
  );
}
