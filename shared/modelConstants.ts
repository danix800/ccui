/**
 * Centralized Model Definitions
 * Single source of truth for all supported AI models
 */

/**
 * Type definition for model option
 */
export interface ModelOption {
  value: string;
  label: string;
}

/**
 * Type definition for model configuration
 */
export interface ModelConfig {
  OPTIONS: ModelOption[];
  DEFAULT: string;
}

/**
 * Claude (Anthropic) Models
 *
 * Note: Claude uses two different formats:
 * - SDK format ('sonnet', 'opus') - used by the UI and claude-sdk.js
 * - API format ('claude-sonnet-4.6') - used by slash commands for display
 */
export const CLAUDE_MODELS: ModelConfig = {
  // Models in SDK format (what the actual SDK accepts)
  OPTIONS: [
    { value: 'opus', label: 'Opus' },
    { value: 'sonnet', label: 'Sonnet' },
    { value: 'haiku', label: 'Haiku' },
    { value: 'opusplan', label: 'Opus Plan' },
    { value: 'sonnet[1m]', label: 'Sonnet [1M]' },
  ],

  // Default model - can be overridden by CLAUDE_DEFAULT_MODEL env var on server
  DEFAULT: 'claude-opus-4-7',
} as const;

/**
 * Cursor Models
 */
export const CURSOR_MODELS: ModelConfig = {
  OPTIONS: [
    { value: 'gpt-5.2-high', label: 'GPT-5.2 High' },
    { value: 'gemini-3-pro', label: 'Gemini 3 Pro' },
    { value: 'opus-4.5-thinking', label: 'Claude 4.5 Opus (Thinking)' },
    { value: 'gpt-5.2', label: 'GPT-5.2' },
    { value: 'gpt-5.1', label: 'GPT-5.1' },
    { value: 'gpt-5.1-high', label: 'GPT-5.1 High' },
    { value: 'composer-1', label: 'Composer 1' },
    { value: 'auto', label: 'Auto' },
    { value: 'sonnet-4.6', label: 'Claude 4.6 Sonnet' },
    { value: 'sonnet-4.6-thinking', label: 'Claude 4.6 Sonnet (Thinking)' },
    { value: 'opus-4.6', label: 'Claude 4.6 Opus' },
    { value: 'gpt-5.1-codex', label: 'GPT-5.1 Codex' },
    { value: 'gpt-5.1-codex-high', label: 'GPT-5.1 Codex High' },
    { value: 'gpt-5.1-codex-max', label: 'GPT-5.1 Codex Max' },
    { value: 'gpt-5.1-codex-max-high', label: 'GPT-5.1 Codex Max High' },
    { value: 'opus-4.1', label: 'Claude 4.1 Opus' },
    { value: 'grok', label: 'Grok' },
  ],

  DEFAULT: 'gpt-5',
} as const;

/**
 * Codex (OpenAI) Models
 */
export const CODEX_MODELS: ModelConfig = {
  OPTIONS: [
    { value: 'gpt-5.2', label: 'GPT-5.2' },
    { value: 'gpt-5.1-codex-max', label: 'GPT-5.1 Codex Max' },
    { value: 'o3', label: 'O3' },
    { value: 'o4-mini', label: 'O4-mini' },
  ],

  DEFAULT: 'gpt-5.2',
} as const;

/**
 * OpenCode Models
 */
export const OPENCODE_MODELS: ModelConfig = {
  OPTIONS: [
    { value: 'openai/gpt-5.3-codex', label: 'GPT-5.3 Codex' },
    { value: 'openai/gpt-5.3-codex-spark', label: 'GPT-5.3 Codex Spark' },
    { value: '', label: 'CLI Default' },
  ],
  DEFAULT: 'openai/gpt-5.3-codex',
} as const;

/**
 * DeepSeek Harness (dsh) Models
 *
 * The empty value keeps whatever the dsh profile (headless) or the ACP session
 * declares, which is the safest choice across dsh releases. Non-empty values
 * are matched against the live ACP model catalog when the ACP runtime is used,
 * and written as an `agent-default-model` patch for the headless fallback.
 */
export const DSH_MODELS: ModelConfig = {
  OPTIONS: [
    { value: '', label: 'dsh Default' },
    { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
    { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
    { value: 'deepseek-flash', label: 'DeepSeek Flash (older dsh)' },
  ],
  DEFAULT: '',
} as const;

/**
 * Type for all available model systems
 */
export type ModelSystem = 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';

/**
 * Union type for all possible model values
 */
export type ClaudeModelValue = (typeof CLAUDE_MODELS.OPTIONS)[number]['value'];
export type CursorModelValue = (typeof CURSOR_MODELS.OPTIONS)[number]['value'];
export type CodexModelValue = (typeof CODEX_MODELS.OPTIONS)[number]['value'];
export type OpencodeModelValue = (typeof OPENCODE_MODELS.OPTIONS)[number]['value'];
export type DshModelValue = (typeof DSH_MODELS.OPTIONS)[number]['value'];
export type ModelValue =
  | ClaudeModelValue
  | CursorModelValue
  | CodexModelValue
  | OpencodeModelValue
  | DshModelValue;
