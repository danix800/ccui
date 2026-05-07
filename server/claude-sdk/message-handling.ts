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
  /** Cumulative tokens for cost tracking and delta calculation */
  cumulative: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  };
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
  priority?: 'now' | 'next' | 'later'
): SDKUserMessage {
  // Build content array: images first, then text
  const content: Array<ImageContentBlock | { type: 'text'; text: string }> = [];

  // Add image content blocks if provided
  if (imageContentBlocks && imageContentBlocks.length > 0) {
    content.push(...imageContentBlocks);
  }

  // Add text content (ccui-mid is embedded by core.ts inside the <system-reminder> block)
  if (text) {
    content.push({ type: 'text', text });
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

  // Per-request tokens represent current context window occupancy
  const inputTokens = modelData.inputTokens || 0;
  const outputTokens = modelData.outputTokens || 0;
  const cacheReadTokens = modelData.cacheReadInputTokens || 0;
  const cacheCreationTokens = modelData.cacheCreationInputTokens || 0;

  // Context usage = input tokens only (matches API endpoint calculation)
  // Output tokens are not part of the context window occupancy
  const totalUsed = inputTokens + cacheReadTokens + cacheCreationTokens;

  const contextWindow = parseInt(process.env.CONTEXT_WINDOW || '160000') || 160000;

  // Calculate cost using cumulative tokens if available (for accurate session cost)
  const costInputTokens = modelData.cumulativeInputTokens || inputTokens;
  const costOutputTokens = modelData.cumulativeOutputTokens || outputTokens;
  const costCacheReadTokens = modelData.cumulativeCacheReadInputTokens || cacheReadTokens;
  const costCacheCreationTokens =
    modelData.cumulativeCacheCreationInputTokens || cacheCreationTokens;
  const tokenCounts: TokenCounts = {
    inputTokens: costInputTokens,
    outputTokens: costOutputTokens,
    cacheReadTokens: costCacheReadTokens,
    cacheCreationTokens: costCacheCreationTokens,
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
    cumulative: {
      inputTokens: costInputTokens,
      outputTokens: costOutputTokens,
      cacheReadTokens: costCacheReadTokens,
      cacheCreationTokens: costCacheCreationTokens,
    },
  };
}

export { textToSDKUserMessage, transformMessage, extractTokenBudget };
