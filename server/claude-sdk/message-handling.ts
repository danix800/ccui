/**
 * Message handling and transformation utilities
 */

import { createLogger } from '@server/utils/logger';
import { resolveModelPricing, calculateCost } from '@shared/pricing';

import type { ImageContentBlock } from '@server/claude-sdk/stream-handler';
import type { TokenCounts } from '@shared/pricing';

const log = createLogger(import.meta.url);

// Type definitions
export interface SDKUserMessage {
  type: 'user';
  message: {
    role: 'user';
    content: Array<ImageContentBlock | { type: 'text'; text: string }>;
  };
  session_id: string;
  parent_tool_use_id: null;
  priority?: 'now' | 'next' | 'later';
}

export interface TokenBudget {
  used: number;
  total: number;
}

export interface TokenBudgetDetail extends TokenBudget {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  model: string;
  costUsd: number;
}

export interface ModelUsageData {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
  cumulativeInputTokens?: number;
  cumulativeOutputTokens?: number;
  cumulativeCacheReadInputTokens?: number;
  cumulativeCacheCreationInputTokens?: number;
}

export interface ResultMessage {
  type: string;
  modelUsage?: Record<string, ModelUsageData>;
}

/**
 * Converts a text prompt to SDKUserMessage format
 * Required when using AsyncIterable<SDKUserMessage> as prompt
 */
function textToSDKUserMessage(
  text: string,
  sessionId: string,
  imageContentBlocks: ImageContentBlock[] = [],
  priority?: 'now' | 'next' | 'later',
  clientMessageId?: string
): SDKUserMessage {
  // Build content array: images first, then text
  const content: Array<ImageContentBlock | { type: 'text'; text: string }> = [];

  // Add image content blocks if provided
  if (imageContentBlocks && imageContentBlocks.length > 0) {
    content.push(...imageContentBlocks);
  }

  // Add text content, embedding clientMessageId as a hidden marker so it
  // survives SDK serialization to JSONL (the SDK strips unknown top-level
  // fields but preserves message content verbatim).
  if (text) {
    const markedText = clientMessageId ? `<!-- ccui-mid:${clientMessageId} -->\n${text}` : text;
    content.push({ type: 'text', text: markedText });
  }

  const msg: SDKUserMessage = {
    type: 'user',
    message: {
      role: 'user',
      content: content,
    },
    session_id: sessionId,
    parent_tool_use_id: null,
  };

  if (priority) {
    msg.priority = priority;
  }

  return msg;
}

/**
 * Transforms SDK messages to WebSocket format expected by frontend
 */
function transformMessage(sdkMessage: unknown): unknown {
  // SDK messages are already in a format compatible with the frontend
  // The CLI sends them wrapped in {type: 'claude-response', data: message}
  // We'll do the same here to maintain compatibility
  return sdkMessage;
}

/**
 * Extracts token usage from SDK result messages
 */
function extractTokenBudget(resultMessage: ResultMessage): TokenBudgetDetail | null {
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
  const cacheReadTokens =
    modelData.cumulativeCacheReadInputTokens || modelData.cacheReadInputTokens || 0;
  const cacheCreationTokens =
    modelData.cumulativeCacheCreationInputTokens || modelData.cacheCreationInputTokens || 0;

  // Total used = input + output + cache tokens
  const totalUsed = inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens;

  // Use configured context window budget from environment (default 160000)
  // This is the user's budget limit, not the model's context window
  const contextWindow = parseInt(process.env.CONTEXT_WINDOW || '160000') || 160000;

  // Calculate cost
  const tokenCounts: TokenCounts = {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
  };
  const pricing = resolveModelPricing(modelKey);
  const costUsd = calculateCost(tokenCounts, pricing);

  log.debug(
    `Token calculation: input=${inputTokens}, output=${outputTokens}, cache=${cacheReadTokens + cacheCreationTokens}, total=${totalUsed}/${contextWindow}, cost=$${costUsd.toFixed(4)}`
  );

  return {
    used: totalUsed,
    total: contextWindow,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    model: modelKey,
    costUsd,
  };
}

export { textToSDKUserMessage, transformMessage, extractTokenBudget };
