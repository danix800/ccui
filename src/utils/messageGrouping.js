/**
 * Utility function to determine if messages should be grouped together
 * @param {Object} prevMessage - Previous message in the chat
 * @param {Object} message - Current message
 * @returns {boolean} Whether messages should be grouped
 */
export function shouldGroupMessages(prevMessage, message) {
  return prevMessage && prevMessage.type === message.type &&
         ((prevMessage.type === 'assistant') ||
          (prevMessage.type === 'user') ||
          (prevMessage.type === 'tool') ||
          (prevMessage.type === 'error'));
}