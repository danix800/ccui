/**
 * Model Pricing Configuration
 *
 * Token prices per 1M tokens (USD) for Anthropic Claude models.
 * Used for cost estimation in token usage tracking.
 */

export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
  cacheWritePerMillion: number;
  cacheReadPerMillion: number;
}

/**
 * Pricing table for known Claude models.
 * Keys are model ID prefixes — lookup uses prefix matching
 * so versioned IDs like 'claude-haiku-4-5-20251001' resolve correctly.
 */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  'claude-opus-4-7': {
    inputPerMillion: 5.0,
    outputPerMillion: 25.0,
    cacheWritePerMillion: 6.25,
    cacheReadPerMillion: 0.5,
  },
  'claude-opus-4-6': {
    inputPerMillion: 5.0,
    outputPerMillion: 25.0,
    cacheWritePerMillion: 6.25,
    cacheReadPerMillion: 0.5,
  },
  'claude-sonnet-4-6': {
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheWritePerMillion: 3.75,
    cacheReadPerMillion: 0.3,
  },
  'claude-haiku-4-5': {
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
    cacheWritePerMillion: 1.25,
    cacheReadPerMillion: 0.1,
  },
};

/** Fallback pricing for unknown models (uses Sonnet rates) */
export const DEFAULT_PRICING: ModelPricing = MODEL_PRICING['claude-sonnet-4-6'];

/**
 * Resolve pricing for a model ID.
 * Tries exact match first, then prefix match for versioned IDs.
 */
export function resolveModelPricing(modelId: string): ModelPricing {
  if (MODEL_PRICING[modelId]) return MODEL_PRICING[modelId];
  const prefix = Object.keys(MODEL_PRICING).find((k) => modelId.startsWith(k));
  return prefix ? MODEL_PRICING[prefix] : DEFAULT_PRICING;
}

export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

/**
 * Calculate USD cost from token counts and pricing.
 */
export function calculateCost(tokens: TokenCounts, pricing: ModelPricing): number {
  return (
    (tokens.inputTokens * pricing.inputPerMillion +
      tokens.outputTokens * pricing.outputPerMillion +
      tokens.cacheCreationTokens * pricing.cacheWritePerMillion +
      tokens.cacheReadTokens * pricing.cacheReadPerMillion) /
    1_000_000
  );
}
