/**
 * Message grouping utilities
 */

/**
 * Message interface for grouping
 */
export interface Message {
  type: 'assistant' | 'user' | 'tool' | 'error' | string;
  [key: string]: any;
}

/**
 * Utility function to determine if messages should be grouped together
 * @param prevMessage - Previous message in the chat
 * @param message - Current message
 * @returns Whether messages should be grouped
 */
export function shouldGroupMessages(
  prevMessage: Message | null | undefined,
  message: Message
): boolean {
  return !!(prevMessage && prevMessage.type === message.type &&
           ((prevMessage.type === 'assistant') ||
            (prevMessage.type === 'user') ||
            (prevMessage.type === 'tool') ||
            (prevMessage.type === 'error')));
}