/**
 * CCUI Microcompact — size-aware tool result and input clearing
 *
 * Loaded dynamically by the stub injected into cli.js by patch-clear-tool-uses.js.
 * Implements a variant of Claude Code's maybeTimeBasedMicrocompact that clears
 * old tool results based on token size rather than a time gap.
 *
 * Original source: claude-code/src/services/compact/microCompact.ts
 * All function and constant names below match their originals in that file.
 *
 * Configuration (env vars — "PATHCHED" spelling is intentional):
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_TRIGGER_THRESHOLD  (default 40)
 *     Start clearing when this many compactable tool results exist.
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_KEEP_RECENT        (default 30)
 *     Always preserve this many most-recent results, regardless of size.
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_MIN_TOKENS         (default 2000)
 *     Only clear results exceeding this estimated token count.
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_INPUT_MIN_TOKENS   (default 2000)
 *     Only clear inputs exceeding this estimated token count.
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_INPUT_ENABLED      (default true)
 *     Set to "false" to disable input compression entirely.
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_DEBUG              (if set to any value)
 *     Write per-call debug log to .claude-code-ui/server.log
 *
 * Phase 1: replaces tool_result content with CLEARED_MESSAGE
 * Phase 2: replaces large tool_use inputs with { _cleared: "..." } references
 * Both phases only modify the API-bound message copy. The JSONL transcript is
 * never modified.
 */

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// Append to .claude-code-ui/server.log in the project root (one level above scripts/)
const SERVER_LOG = resolve(__dirname, '..', '.claude-code-ui', 'server.log')

// Tool result page-out directory (one level above scripts/, under .claude-code-ui/)
const TOOL_RESULTS_DIR = resolve(__dirname, '..', '.claude-code-ui', 'tool-results')
let _toolResultsDirReady = false

// ---------------------------------------------------------------------------
// Constants  (source: microCompact.ts)
// ---------------------------------------------------------------------------

/**
 * Replacement string for cleared tool results.
 * Source: TIME_BASED_MC_CLEARED_MESSAGE / TOOL_RESULT_CLEARED_MESSAGE
 */
const CLEARED_MESSAGE = '[Old tool result content cleared]'

/**
 * Approximate token size assigned to image and document blocks.
 * Source: IMAGE_MAX_TOKEN_SIZE
 */
const IMAGE_TOKEN_SIZE = 2000

/**
 * Tool names whose results are eligible for clearing.
 * Source: COMPACTABLE_TOOLS in microCompact.ts
 * Extended at runtime by CCUI_PATHCHED_TOOL_USE_CLEAN_EXTRA_TOOLS (comma-separated).
 */
const COMPACTABLE_TOOLS = new Set([
  'Read',       // FILE_READ_TOOL_NAME
  'Bash',       // BASH_TOOL_NAME  (part of SHELL_TOOL_NAMES)
  'PowerShell', // POWERSHELL_TOOL_NAME  (part of SHELL_TOOL_NAMES)
  'Grep',       // GREP_TOOL_NAME
  'Glob',       // GLOB_TOOL_NAME
  'WebSearch',  // WEB_SEARCH_TOOL_NAME
  'WebFetch',   // WEB_FETCH_TOOL_NAME
  'Edit',       // FILE_EDIT_TOOL_NAME
  'Write',      // FILE_WRITE_TOOL_NAME
])

if (process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_EXTRA_TOOLS) {
  for (const name of process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_EXTRA_TOOLS.split(',')) {
    const trimmed = name.trim()
    if (trimmed) COMPACTABLE_TOOLS.add(trimmed)
  }
}

// ---------------------------------------------------------------------------
// Token estimation  (source: tokenEstimation.ts, microCompact.ts)
// ---------------------------------------------------------------------------

/**
 * Rough token count from string length.
 * Source: roughTokenCountEstimation(content, bytesPerToken=4)
 */
function roughTokenCountEstimation(text) {
  return Math.round(text.length / 4)
}

/**
 * Estimate the token cost of a single tool_result block.
 * Source: calculateToolResultTokens in microCompact.ts
 *
 * @param {object} block - A tool_result content block
 * @returns {number} Estimated token count
 */
function calculateToolResultTokens(block) {
  if (!block.content) return 0
  if (typeof block.content === 'string') {
    return roughTokenCountEstimation(block.content)
  }
  // Array of TextBlockParam | ImageBlockParam | DocumentBlockParam
  return block.content.reduce((sum, item) => {
    if (item.type === 'text') return sum + roughTokenCountEstimation(item.text)
    if (item.type === 'image' || item.type === 'document') return sum + IMAGE_TOKEN_SIZE
    return sum
  }, 0)
}

// ---------------------------------------------------------------------------
// Core microcompact logic  (source: microCompact.ts)
// ---------------------------------------------------------------------------

/**
 * Walk messages and collect tool_use IDs whose tool name is in COMPACTABLE_TOOLS,
 * in encounter order (oldest first).
 * Source: collectCompactableToolIds in microCompact.ts
 *
 * @param {object[]} messages
 * @returns {string[]} Ordered array of compactable tool_use IDs
 */
function collectCompactableToolIds(messages) {
  const ids = []
  for (const message of messages) {
    if (message.type === 'assistant' && Array.isArray(message.message.content)) {
      for (const block of message.message.content) {
        if (block.type === 'tool_use' && COMPACTABLE_TOOLS.has(block.name)) {
          ids.push(block.id)
        }
      }
    }
  }
  return ids
}

/**
 * Serialize a tool_result block's content to a string for file storage.
 *
 * @param {*} content - The tool_result content (string, array, or other)
 * @returns {string}
 */
function serializeContent(content) {
  if (typeof content === 'string') return content
  try {
    return JSON.stringify(content, null, 2)
  } catch {
    return String(content)
  }
}

/**
 * Write a tool result to disk before clearing it from the conversation.
 * Returns the file path on success, or null on failure.
 *
 * @param {string} toolUseId - The globally unique tool_use_id
 * @param {*}      content   - The original tool_result content
 * @returns {string|null} File path or null
 */
function pageOutToolResult(toolUseId, content) {
  try {
    if (!_toolResultsDirReady) {
      mkdirSync(TOOL_RESULTS_DIR, { recursive: true })
      _toolResultsDirReady = true
    }
    const filePath = resolve(TOOL_RESULTS_DIR, `${toolUseId}.txt`)
    writeFileSync(filePath, serializeContent(content))
    return filePath
  } catch (err) {
    writeLog([`WARN page-out failed for ${toolUseId}: ${err?.message || err}`])
    return null
  }
}

/**
 * Write a tool input to disk before clearing it from the conversation.
 * Returns the file path on success, or null on failure.
 *
 * @param {string} toolUseId - The globally unique tool_use_id
 * @param {object} input     - The original tool_use input object
 * @returns {string|null} File path or null
 */
function pageOutToolInput(toolUseId, input) {
  try {
    if (!_toolResultsDirReady) {
      mkdirSync(TOOL_RESULTS_DIR, { recursive: true })
      _toolResultsDirReady = true
    }
    const filePath = resolve(TOOL_RESULTS_DIR, `${toolUseId}_input.txt`)
    writeFileSync(filePath, JSON.stringify(input, null, 2))
    return filePath
  } catch (err) {
    writeLog([`WARN input page-out failed for ${toolUseId}: ${err?.message || err}`])
    return null
  }
}

/**
 * Apply selective content-clearing: replace tool_result content for IDs in
 * clearSet with a reference to the paged-out file. Returns a new messages
 * array; only messages with cleared results are re-created — others are
 * shared references.
 *
 * Source: inlined messages.map() logic in maybeTimeBasedMicrocompact.
 * Named here as clearToolResults (no original standalone name — it was inlined).
 *
 * @param {object[]} messages
 * @param {Set<string>} clearSet - tool_use IDs to clear
 * @returns {object[]} New messages array with cleared results
 */
function clearToolResults(messages, clearSet) {
  return messages.map(message => {
    if (message.type !== 'user' || !Array.isArray(message.message.content)) {
      return message
    }
    let touched = false
    const newContent = message.message.content.map(block => {
      if (
        block.type === 'tool_result' &&
        clearSet.has(block.tool_use_id) &&
        block.content !== CLEARED_MESSAGE &&
        !String(block.content).startsWith('[Old tool result content cleared')
      ) {
        touched = true
        const filePath = pageOutToolResult(block.tool_use_id, block.content)
        const replacement = filePath
          ? `[Old tool result content cleared, stored at ${filePath}]`
          : CLEARED_MESSAGE
        return { ...block, content: replacement }
      }
      return block
    })
    if (!touched) return message
    return { ...message, message: { ...message.message, content: newContent } }
  })
}

// ---------------------------------------------------------------------------
// Debug logging
// ---------------------------------------------------------------------------

// Match .claude-code-ui/server.log format: [ISO] \x1b[2m[DEBUG]\x1b[0m [module] message
const LOG_MODULE = 'ccui-microcompact'
const LOG_PREFIX_DEBUG = '\x1b[2m[DEBUG]\x1b[0m'

function writeLog(lines) {
  try {
    const ts = new Date().toISOString()
    const entry = lines
      .map(line => `[${ts}] ${LOG_PREFIX_DEBUG} [${LOG_MODULE}] ${line}\n`)
      .join('')
    appendFileSync(SERVER_LOG, entry)
  } catch {
    // Logging must never break the query — swallow silently
  }
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Size-aware microcompact: clears large old tool results before each API call.
 *
 * Corresponds to microcompactMessages (qc in the bundle). pW4() (the original
 * pre-flight call inside qc) is invoked by the stub in cli.js before delegating
 * here, so this function does not need to call it.
 *
 * @param {object[]} messages - Full conversation messages (API format)
 * @param {object}   _toolUseContext - Unused; forwarded for signature compat
 * @param {string}   _querySource    - Unused; forwarded for signature compat
 * @returns {{ messages: object[] }}
 */
export default function microcompact(messages, _toolUseContext, _querySource) {
  const triggerThreshold = Number(
    process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_TRIGGER_THRESHOLD ?? 40,
  )
  const keepRecent = Number(
    process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_KEEP_RECENT ?? 30,
  )
  const minTokens = Number(
    process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_MIN_TOKENS ?? 2000,
  )
  const debug = Boolean(process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_DEBUG)

  // Phase 2 config: tool input compression
  const inputMinTokens = Number(
    process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_INPUT_MIN_TOKENS ?? 2000,
  )
  const inputEnabled =
    process.env.CCUI_PATHCHED_TOOL_USE_CLEAN_INPUT_ENABLED !== 'false'

  const compactableIds = collectCompactableToolIds(messages)

  // --- Below threshold: nothing to do ---
  if (compactableIds.length <= triggerThreshold) {
    if (debug) {
      writeLog([
        `pid=${process.pid} compactable=${compactableIds.length}/${triggerThreshold} → below threshold, skip`,
      ])
    }
    return { messages }
  }

  // --- Above threshold: determine what to clear ---

  // The most recent keepRecent IDs are always preserved regardless of size
  const keepSet = new Set(compactableIds.slice(-keepRecent))

  // Build id → tool_result block map for token estimation
  const resultMap = new Map()
  // Build id → tool_use block map for input compression
  const toolUseMap = new Map()
  for (const message of messages) {
    if (message.type === 'user' && Array.isArray(message.message.content)) {
      for (const block of message.message.content) {
        if (block.type === 'tool_result') {
          resultMap.set(block.tool_use_id, block)
        }
      }
    }
    if (message.type === 'assistant' && Array.isArray(message.message.content)) {
      for (const block of message.message.content) {
        if (block.type === 'tool_use' && COMPACTABLE_TOOLS.has(block.name)) {
          toolUseMap.set(block.id, block)
        }
      }
    }
  }

  // Collect IDs to clear: old (not in keepSet) AND large (> minTokens)
  const clearSet = new Set()
  for (const id of compactableIds) {
    if (!keepSet.has(id)) {
      const block = resultMap.get(id)
      if (block && calculateToolResultTokens(block) > minTokens) {
        clearSet.add(id)
      }
    }
  }

  // --- Phase 1: Clear tool results ---
  const phase1Messages = clearSet.size > 0
    ? clearToolResults(messages, clearSet)
    : messages

  // --- Phase 2: Clear tool inputs ---
  const inputClearSet = new Set()
  if (inputEnabled) {
    for (const id of compactableIds) {
      if (keepSet.has(id)) continue
      const useBlock = toolUseMap.get(id)
      if (!useBlock) continue
      if (useBlock.input?._cleared) continue
      const inputStr = JSON.stringify(useBlock.input)
      if (roughTokenCountEstimation(inputStr) <= inputMinTokens) continue
      // Only compress successful calls — preserve input for error diagnostics
      const resultBlock = resultMap.get(id)
      if (resultBlock?.is_error) continue
      inputClearSet.add(id)
    }
  }

  let finalMessages = phase1Messages
  if (inputClearSet.size > 0) {
    finalMessages = phase1Messages.map(message => {
      if (message.type !== 'assistant' || !Array.isArray(message.message.content)) {
        return message
      }
      let touched = false
      const newContent = message.message.content.map(block => {
        if (block.type === 'tool_use' && inputClearSet.has(block.id)) {
          touched = true
          const filePath = pageOutToolInput(block.id, block.input)
          const replacement = filePath
            ? { _cleared: `[Tool input cleared, stored at ${filePath}]` }
            : { _cleared: '[Tool input cleared]' }
          return { ...block, input: replacement }
        }
        return block
      })
      if (!touched) return message
      return { ...message, message: { ...message.message, content: newContent } }
    })
  }

  // --- Debug log ---
  if (debug) {
    const lines = [
      `pid=${process.pid} compactable=${compactableIds.length}` +
        ` threshold=${triggerThreshold} keep=${keepRecent} min=${minTokens}t` +
        ` results_cleared=${clearSet.size} inputs_cleared=${inputClearSet.size}`,
    ]
    let totalResultTokensSaved = 0
    for (const id of clearSet) {
      const tokens = calculateToolResultTokens(resultMap.get(id))
      totalResultTokensSaved += tokens
      lines.push(`  CLEAR_RESULT ${id} ${tokens}t`)
    }
    let totalInputTokensSaved = 0
    for (const id of inputClearSet) {
      const useBlock = toolUseMap.get(id)
      const tokens = roughTokenCountEstimation(JSON.stringify(useBlock.input))
      totalInputTokensSaved += tokens
      lines.push(`  CLEAR_INPUT ${id} ${useBlock.name} ${tokens}t`)
    }
    if (clearSet.size > 0 || inputClearSet.size > 0) {
      lines.push(`  result_tokens_saved=${totalResultTokensSaved} input_tokens_saved=${totalInputTokensSaved}`)
    }
    writeLog(lines)
  }

  if (clearSet.size === 0 && inputClearSet.size === 0) {
    return { messages }
  }

  return { messages: finalMessages }
}
