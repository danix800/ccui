/**
 * PostToolUse hook for smart truncation of oversized MCP tool results.
 *
 * Layer 1 of context optimization: intercepts MCP tool responses at return time
 * and truncates oversized results BEFORE they enter the conversation context.
 * Full results are paged out to disk so LLM can Read them when needed.
 *
 * Only affects MCP tools (updatedMCPToolOutput). Built-in tools (Read/Bash/etc.)
 * are handled by L0 microcompact.
 */

import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type {
  HookCallback,
  HookCallbackMatcher,
  PostToolUseHookInput,
  SyncHookJSONOutput,
} from '@anthropic-ai/claude-agent-sdk';

const log = createLogger(import.meta.url);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Default threshold in bytes. Override via CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD */
const DEFAULT_THRESHOLD_BYTES = 20_000; // ~5K tokens

/** How many bytes to keep from the start of a truncated result */
const HEAD_BYTES_RATIO = 0.6;

/** How many bytes to keep from the end of a truncated result */
const TAIL_BYTES_RATIO = 0.3;

// Reserve ~10% for the truncation marker

/** Maximum number of items to keep in list-like truncation */
const MAX_LIST_ITEMS = 20;

/** Directory for paged-out tool results */
const TOOL_RESULTS_DIR = path.resolve('.claude-code-ui', 'tool-results');
let _toolResultsDirReady = false;

/**
 * Returns the configured truncation threshold in bytes.
 */
export function getThresholdBytes(): number {
  const envVal = process.env.CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD;
  if (envVal) {
    const parsed = parseInt(envVal, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_THRESHOLD_BYTES;
}

// ---------------------------------------------------------------------------
// Page-out to disk
// ---------------------------------------------------------------------------

/**
 * Write a tool result to disk. Returns the file path on success, or null.
 */
function pageOutToolResult(toolUseId: string, content: string): string | null {
  try {
    if (!_toolResultsDirReady) {
      fs.mkdirSync(TOOL_RESULTS_DIR, { recursive: true });
      _toolResultsDirReady = true;
    }
    const filePath = path.resolve(TOOL_RESULTS_DIR, `${toolUseId}.txt`);
    fs.writeFileSync(filePath, content);
    return filePath;
  } catch (err) {
    log.warn('page-out failed', { toolUseId, err: (err as Error).message });
    return null;
  }
}

// ---------------------------------------------------------------------------
// Smart truncation strategies
// ---------------------------------------------------------------------------

/**
 * Truncate a plain text/code string: keep first N + last N lines.
 */
export function truncateText(text: string, maxBytes: number): string {
  if (text.length <= maxBytes) return text;

  const headBytes = Math.floor(maxBytes * HEAD_BYTES_RATIO);
  const tailBytes = Math.floor(maxBytes * TAIL_BYTES_RATIO);

  const lines = text.split('\n');
  if (lines.length <= 6) {
    // Very few lines but each is huge — byte-level truncation
    const head = text.slice(0, headBytes);
    const tail = text.slice(-tailBytes);
    const omitted = text.length - headBytes - tailBytes;
    return `${head}\n\n[... ${omitted.toLocaleString()} chars truncated ...]\n\n${tail}`;
  }

  // Line-level truncation: find how many lines fit
  let headSize = 0;
  let headLineCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineSize = lines[i].length + 1; // +1 for newline
    if (headSize + lineSize > headBytes) break;
    headSize += lineSize;
    headLineCount++;
  }

  let tailSize = 0;
  let tailLineCount = 0;
  for (let i = lines.length - 1; i >= headLineCount; i--) {
    const lineSize = lines[i].length + 1;
    if (tailSize + lineSize > tailBytes) break;
    tailSize += lineSize;
    tailLineCount++;
  }

  const headLines = lines.slice(0, headLineCount);
  const tailLines = tailLineCount > 0 ? lines.slice(-tailLineCount) : [];
  const omittedLines = lines.length - headLineCount - tailLineCount;

  return [
    ...headLines,
    '',
    `[... ${omittedLines} lines truncated (${(text.length - headSize - tailSize).toLocaleString()} chars) ...]`,
    '',
    ...tailLines,
  ].join('\n');
}

/**
 * Truncate a JSON value intelligently:
 * - For arrays: keep first N items + count marker
 * - For objects with large string values: truncate those values
 * - Falls back to text truncation for the serialized form
 */
export function truncateJSON(value: unknown, maxBytes: number): unknown {
  if (Array.isArray(value)) {
    return truncateArray(value, maxBytes);
  }

  if (value !== null && typeof value === 'object') {
    return truncateObject(value as Record<string, unknown>, maxBytes);
  }

  if (typeof value === 'string') {
    return truncateText(value, maxBytes);
  }

  return value;
}

/**
 * Truncate an array: keep first N items, add count marker.
 */
function truncateArray(arr: unknown[], maxBytes: number): unknown {
  if (arr.length <= 3) {
    return arr.map((item) => truncateJSON(item, Math.floor(maxBytes / arr.length)));
  }

  let kept = Math.min(arr.length, MAX_LIST_ITEMS);
  let serialized = JSON.stringify(arr.slice(0, kept));

  while (serialized.length > maxBytes && kept > 1) {
    kept = Math.max(1, Math.floor(kept / 2));
    serialized = JSON.stringify(arr.slice(0, kept));
  }

  if (kept >= arr.length) {
    return arr.map((item) => truncateJSON(item, Math.floor(maxBytes / arr.length)));
  }

  const truncatedArr = arr.slice(0, kept);
  truncatedArr.push(`[... ${arr.length - kept} more items (${arr.length} total) ...]`);
  return truncatedArr;
}

/**
 * Truncate large string values inside an object while preserving structure.
 */
function truncateObject(obj: Record<string, unknown>, maxBytes: number): Record<string, unknown> {
  const serialized = JSON.stringify(obj);
  if (serialized.length <= maxBytes) return obj;

  const entries = Object.entries(obj);
  const result: Record<string, unknown> = {};
  const keyBudget = Math.floor(maxBytes / Math.max(entries.length, 1));

  for (const [key, val] of entries) {
    if (typeof val === 'string' && val.length > keyBudget) {
      result[key] = truncateText(val, keyBudget);
    } else if (Array.isArray(val)) {
      result[key] = truncateJSON(val, keyBudget);
    } else if (val !== null && typeof val === 'object') {
      result[key] = truncateJSON(val, keyBudget);
    } else {
      result[key] = val;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Main truncation dispatcher
// ---------------------------------------------------------------------------

/**
 * Truncate a tool response to fit within the byte threshold.
 * Dispatches to the appropriate strategy based on content type.
 *
 * Returns the truncated output or null if no truncation was needed.
 */
export function truncateToolResponse(
  toolResponse: unknown,
  thresholdBytes: number
): { truncated: unknown; originalSize: number; truncatedSize: number } | null {
  const serialized = typeof toolResponse === 'string' ? toolResponse : JSON.stringify(toolResponse);

  const originalSize = serialized.length;
  if (originalSize <= thresholdBytes) return null;

  let truncated: unknown;

  if (typeof toolResponse === 'string') {
    try {
      const parsed = JSON.parse(toolResponse);
      const truncatedParsed = truncateJSON(parsed, thresholdBytes);
      truncated = JSON.stringify(truncatedParsed);
    } catch {
      truncated = truncateText(toolResponse, thresholdBytes);
    }
  } else {
    truncated = truncateJSON(toolResponse, thresholdBytes);
  }

  const truncatedSerialized = typeof truncated === 'string' ? truncated : JSON.stringify(truncated);

  return {
    truncated,
    originalSize,
    truncatedSize: truncatedSerialized.length,
  };
}

// ---------------------------------------------------------------------------
// PostToolUse Hook
// ---------------------------------------------------------------------------

/**
 * Creates the PostToolUse hook callback for smart truncation + page-out.
 */
export function createPostToolUseTruncationHook(): HookCallback {
  const thresholdBytes = getThresholdBytes();
  log.info('PostToolUse truncation hook initialized', { thresholdBytes });

  return async (input, _toolUseId, _opts): Promise<SyncHookJSONOutput> => {
    const postInput = input as PostToolUseHookInput;
    const { tool_name, tool_response, tool_use_id } = postInput;

    const result = truncateToolResponse(tool_response, thresholdBytes);
    if (!result) {
      return { continue: true };
    }

    // Page out full result to disk
    const fullSerialized =
      typeof tool_response === 'string' ? tool_response : JSON.stringify(tool_response);
    const storedPath = pageOutToolResult(tool_use_id, fullSerialized);

    const reduction = (
      ((result.originalSize - result.truncatedSize) / result.originalSize) *
      100
    ).toFixed(1);

    log.info('PostToolUse: truncated MCP tool result', {
      tool: tool_name,
      originalSize: result.originalSize,
      truncatedSize: result.truncatedSize,
      reduction: `${reduction}%`,
      storedAt: storedPath,
    });

    // Build the replacement output — truncated content + file reference
    let updatedOutput = result.truncated;
    if (storedPath) {
      // Wrap in an object or append reference depending on type
      if (typeof updatedOutput === 'string') {
        updatedOutput = `${updatedOutput}\n\n[Truncated from ${result.originalSize} bytes. Full result stored at ${storedPath}]`;
      } else if (updatedOutput !== null && typeof updatedOutput === 'object') {
        (updatedOutput as Record<string, unknown>)._truncation_notice =
          `Truncated from ${result.originalSize} bytes. Full result stored at ${storedPath}`;
      }
    }

    return {
      continue: true,
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        updatedMCPToolOutput: updatedOutput,
        additionalContext: storedPath
          ? `Tool result was truncated (${result.originalSize}→${result.truncatedSize} bytes). Full result at ${storedPath}. Use Read tool to access if needed.`
          : undefined,
      },
    };
  };
}

/**
 * Creates the HookCallbackMatcher array for PostToolUse truncation.
 * Pass this to Options.hooks.PostToolUse when creating SDK sessions.
 */
export function createPostToolUseHookMatchers(): HookCallbackMatcher[] {
  return [
    {
      matcher: '*',
      hooks: [createPostToolUseTruncationHook()],
      timeout: 5,
    },
  ];
}
