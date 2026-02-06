/**
 * Message handling and transformation utilities
 */

/**
 * Converts a text prompt to SDKUserMessage format
 * Required when using AsyncIterable<SDKUserMessage> as prompt
 * @param {string} text - The user's text message
 * @param {string} sessionId - The session ID
 * @param {Array} imageContentBlocks - Optional array of image content blocks
 * @returns {Object} SDKUserMessage object
 */
function textToSDKUserMessage(text, sessionId, imageContentBlocks = []) {
  // Build content array: images first, then text
  const content = [];

  // Add image content blocks if provided
  if (imageContentBlocks && imageContentBlocks.length > 0) {
    content.push(...imageContentBlocks);
  }

  // Add text content
  if (text) {
    content.push({ type: 'text', text: text });
  }

  return {
    type: 'user',
    message: {
      role: 'user',
      content: content,
    },
    session_id: sessionId,
    parent_tool_use_id: null,
  };
}

/**
 * Transforms SDK messages to WebSocket format expected by frontend
 * @param {Object} sdkMessage - SDK message object
 * @returns {Object} Transformed message ready for WebSocket
 */
function transformMessage(sdkMessage) {
  // SDK messages are already in a format compatible with the frontend
  // The CLI sends them wrapped in {type: 'claude-response', data: message}
  // We'll do the same here to maintain compatibility
  return sdkMessage;
}

/**
 * Extracts token usage from SDK result messages
 * @param {Object} resultMessage - SDK result message
 * @returns {Object|null} Token budget object or null
 */
function extractTokenBudget(resultMessage) {
  if (resultMessage.type !== 'result' || !resultMessage.modelUsage) {
    return null;
  }

  // Get the first model's usage data
  const modelKey = Object.keys(resultMessage.modelUsage)[0];
  const modelData = resultMessage.modelUsage[modelKey];

  if (!modelData) {
    return null;
  }

  // Use cumulative tokens if available (tracks total for the session)
  // Otherwise fall back to per-request tokens
  const inputTokens = modelData.cumulativeInputTokens || modelData.inputTokens || 0;
  const outputTokens = modelData.cumulativeOutputTokens || modelData.outputTokens || 0;
  const cacheReadTokens = modelData.cumulativeCacheReadInputTokens || modelData.cacheReadInputTokens || 0;
  const cacheCreationTokens = modelData.cumulativeCacheCreationInputTokens || modelData.cacheCreationInputTokens || 0;

  // Total used = input + output + cache tokens
  const totalUsed = inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens;

  // Use configured context window budget from environment (default 160000)
  // This is the user's budget limit, not the model's context window
  const contextWindow = parseInt(process.env.CONTEXT_WINDOW) || 160000;

  console.log(`Token calculation: input=${inputTokens}, output=${outputTokens}, cache=${cacheReadTokens + cacheCreationTokens}, total=${totalUsed}/${contextWindow}`);

  return {
    used: totalUsed,
    total: contextWindow
  };
}

export {
  textToSDKUserMessage,
  transformMessage,
  extractTokenBudget
};