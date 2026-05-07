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
// Phase 3: Repetition detection + Outline replacement (module-level state)
// ---------------------------------------------------------------------------

/**
 * Persists across calls within the same CLI process (module cached by qc.__m).
 * Tracks command keys that have been cleared, and how many times.
 */
const clearedCommandKeys = new Map() // key → clear_count

/**
 * Code file extensions eligible for outline replacement.
 */
const CODE_EXTENSIONS = new Set([
  '.py', '.ts', '.js', '.tsx', '.jsx', '.rs', '.go', '.java', '.rb',
  '.swift', '.kt', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte',
])

/**
 * CCUI backend URL and token for code-intelligence API.
 */
const CCUI_URL = process.env.CLAUDE_CODE_UI_URL || 'http://localhost:3001'
const CCUI_TOKEN = process.env.CLAUDE_CODE_UI_TOKEN || ''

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
// Phase 3: Command key extraction + Outline generation
// ---------------------------------------------------------------------------

/**
 * Extract a command key from a tool_use block for repetition detection.
 * Returns null if not trackable.
 *
 * @param {object} toolUseBlock - A tool_use content block
 * @returns {string|null}
 */
function extractCommandKey(toolUseBlock) {
  if (!toolUseBlock || !toolUseBlock.input) return null
  if (toolUseBlock.name === 'Read') {
    return toolUseBlock.input.file_path || null
  }
  if (toolUseBlock.name === 'Bash') {
    return toolUseBlock.input.command || null
  }
  return null
}

/**
 * Determine if a file path has a code extension eligible for outline replacement.
 *
 * @param {string} filePath
 * @returns {boolean}
 */
function isCodeFile(filePath) {
  if (!filePath) return false
  const lastDot = filePath.lastIndexOf('.')
  if (lastDot === -1) return false
  return CODE_EXTENSIONS.has(filePath.slice(lastDot).toLowerCase())
}

/**
 * Extract the target file path from a tool_use block (Read or Bash cat).
 * Returns null if not a file-reading operation.
 *
 * @param {object} toolUseBlock
 * @returns {string|null}
 */
function extractFilePath(toolUseBlock) {
  if (!toolUseBlock || !toolUseBlock.input) return null
  if (toolUseBlock.name === 'Read') {
    return toolUseBlock.input.file_path || null
  }
  if (toolUseBlock.name === 'Bash') {
    const cmd = toolUseBlock.input.command || ''
    // Match: cat, cat -n, cat -A, head, tail on a file path
    const match = cmd.match(/^(?:cat|head|tail)(?:\s+-[A-Za-z]+)*\s+(.+)$/)
    if (match) {
      // Strip quotes and trailing whitespace
      return match[1].replace(/^["']|["']$/g, '').trim()
    }
  }
  return null
}

/**
 * Fetch file outline from CCUI backend code-intelligence API.
 *
 * @param {string} filePath - Absolute path to the file
 * @param {string} projectPath - Project root path
 * @returns {Promise<string|null>} Formatted outline or null on failure
 */
async function fetchOutlineFromAPI(filePath, projectPath) {
  try {
    const url = new URL('/api/internal/code-intelligence/outline', CCUI_URL)
    url.searchParams.set('path', filePath)
    url.searchParams.set('project_path', projectPath)
    url.searchParams.set('include_private', 'true')
    const headers = {}
    if (CCUI_TOKEN) headers['Authorization'] = `Bearer ${CCUI_TOKEN}`

    const resp = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(3000),
    })
    if (!resp.ok) return null

    const data = await resp.json()
    const symbols = data?.data
    if (!Array.isArray(symbols) || symbols.length === 0) return null

    return symbols
      .map(s => {
        const label = s.signature || `${s.kind ? s.kind + ' ' : ''}${s.name}`
        return `  ${label}  L${s.lineStart}`
      })
      .join('\n')
  } catch {
    return null
  }
}

/**
 * Rule-based outline extraction from raw file content (fallback).
 *
 * @param {string} content - File content string
 * @param {string} filePath - For extension-based heuristics
 * @returns {string|null} Formatted outline or null if nothing useful
 */
function extractOutlineFallback(content, filePath) {
  if (!content || typeof content !== 'string') return null
  const lines = content.split('\n')
  const ext = filePath ? filePath.slice(filePath.lastIndexOf('.')).toLowerCase() : ''

  let patterns
  if (ext === '.py') {
    patterns = /^(class\s+\w|(?:async\s+)?def\s+\w)/
  } else if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte'].includes(ext)) {
    patterns = /^(?:export\s+)?(?:class\s+\w|(?:async\s+)?function\s+\w|interface\s+\w|type\s+\w)/
  } else if (ext === '.go') {
    patterns = /^(?:func\s+|type\s+\w)/
  } else if (ext === '.rs') {
    patterns = /^(?:pub\s+)?(?:fn\s+|struct\s+|enum\s+|impl\s+|trait\s+)/
  } else if (ext === '.java' || ext === '.kt') {
    patterns = /^\s*(?:public|private|protected|internal)?\s*(?:class\s+|interface\s+|fun\s+|(?:abstract\s+)?(?:open\s+)?(?:data\s+)?class\s+)/
  } else if (ext === '.rb') {
    patterns = /^(?:class\s+|module\s+|def\s+)/
  } else if (ext === '.swift') {
    patterns = /^(?:class\s+|struct\s+|enum\s+|protocol\s+|func\s+)/
  } else {
    // Generic: first 3 + last 3 + stats
    if (lines.length <= 10) return null
    const head = lines.slice(0, 3).map((l, i) => `  L${i + 1}: ${l.substring(0, 80)}`).join('\n')
    const tail = lines.slice(-3).map((l, i) => `  L${lines.length - 2 + i}: ${l.substring(0, 80)}`).join('\n')
    return `${head}\n  ... (${lines.length} lines total)\n${tail}`
  }

  const outline = []
  for (let i = 0; i < lines.length; i++) {
    if (patterns.test(lines[i])) {
      outline.push(`  ${lines[i].trim().substring(0, 60)}  L${i + 1}`)
    }
  }
  if (outline.length === 0) return null
  // Cap at 20 entries to avoid bloat
  if (outline.length > 20) {
    return outline.slice(0, 20).join('\n') + `\n  ... (${outline.length} symbols total)`
  }
  return outline.join('\n')
}

/**
 * Generate a file outline for a cleared tool result.
 * Tries CCUI API first, falls back to rule-based extraction from content.
 *
 * @param {string} filePath - Absolute file path
 * @param {string} content - The original tool result content
 * @returns {Promise<string>} Outline text (may be empty string if nothing useful)
 */
async function generateOutline(filePath, content) {
  // Determine project path from CWD or CCUI env
  const projectPath = process.env.CCUI_PROJECT_PATH || process.cwd()

  // Try API first
  const apiOutline = await fetchOutlineFromAPI(filePath, projectPath)
  if (apiOutline) {
    writeLog([`  OUTLINE_API path=${filePath} symbols=${apiOutline.split('\n').length}`])
    return `\nFile outline:\n${apiOutline}`
  }

  // Fallback: extract from content
  const textContent = typeof content === 'string'
    ? content
    : (Array.isArray(content)
        ? content.filter(b => b.type === 'text').map(b => b.text).join('\n')
        : null)

  if (!textContent) {
    writeLog([`  OUTLINE_NONE path=${filePath} reason=no_text_content`])
    return ''
  }

  // For Read results, strip line-number prefix (cat -n format: "  123\tline content")
  const cleanContent = textContent.replace(/^\s*\d+\t/gm, '')
  const fallbackOutline = extractOutlineFallback(cleanContent, filePath)
  if (fallbackOutline) {
    writeLog([`  OUTLINE_FALLBACK path=${filePath} symbols=${fallbackOutline.split('\n').length}`])
    return `\nFile outline:\n${fallbackOutline}`
  }

  writeLog([`  OUTLINE_NONE path=${filePath} reason=no_pattern_match`])
  return ''
}

// ---------------------------------------------------------------------------
// Core microcompact logic  (source: microCompact.ts)
// ---------------------------------------------------------------------------

/**
 * Walk messages and collect tool_use IDs whose tool name is in COMPACTABLE_TOOLS,
 * in encounter order (oldest first).
 * Phase 3: Excludes IDs whose command key has already been cleared (pinned).
 * Source: collectCompactableToolIds in microCompact.ts
 *
 * @param {object[]} messages
 * @returns {{ ids: string[], pinnedIds: Set<string> }} Ordered compactable IDs + pinned set
 */
function collectCompactableToolIds(messages) {
  const ids = []
  const pinnedIds = new Set()
  for (const message of messages) {
    if (message.type === 'assistant' && Array.isArray(message.message.content)) {
      for (const block of message.message.content) {
        if (block.type === 'tool_use' && COMPACTABLE_TOOLS.has(block.name)) {
          const key = extractCommandKey(block)
          if (key && clearedCommandKeys.has(key)) {
            // This command was cleared before — pin it (don't clear again)
            pinnedIds.add(block.id)
          }
          ids.push(block.id)
        }
      }
    }
  }
  return { ids, pinnedIds }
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
 * clearSet with a reference to the paged-out file. Phase 3: includes file
 * outline for code files. Returns a new messages array; only messages with
 * cleared results are re-created — others are shared references.
 *
 * Source: inlined messages.map() logic in maybeTimeBasedMicrocompact.
 * Named here as clearToolResults (no original standalone name — it was inlined).
 *
 * @param {object[]} messages
 * @param {Set<string>} clearSet - tool_use IDs to clear
 * @param {Map<string, object>} toolUseMap - id → tool_use block map
 * @returns {Promise<object[]>} New messages array with cleared results
 */
async function clearToolResults(messages, clearSet, toolUseMap) {
  // Pre-compute outlines for code file results (async, in parallel)
  const outlineMap = new Map() // tool_use_id → outline string
  const outlinePromises = []
  for (const id of clearSet) {
    const useBlock = toolUseMap.get(id)
    const filePath = extractFilePath(useBlock)
    if (filePath && isCodeFile(filePath)) {
      // Find the result content for fallback extraction
      let resultContent = null
      for (const msg of messages) {
        if (msg.type === 'user' && Array.isArray(msg.message.content)) {
          for (const block of msg.message.content) {
            if (block.type === 'tool_result' && block.tool_use_id === id) {
              resultContent = block.content
              break
            }
          }
        }
        if (resultContent) break
      }
      outlinePromises.push(
        generateOutline(filePath, resultContent).then(outline => {
          if (outline) outlineMap.set(id, outline)
        }),
      )
    }
  }
  if (outlinePromises.length > 0) {
    await Promise.all(outlinePromises)
  }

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
        const outline = outlineMap.get(block.tool_use_id) || ''
        const replacement = filePath
          ? `[Old tool result content cleared, stored at ${filePath}]${outline}`
          : `${CLEARED_MESSAGE}${outline}`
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
 * @returns {Promise<{ messages: object[] }>}
 */
export default async function microcompact(messages, _toolUseContext, _querySource) {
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

  const { ids: compactableIds, pinnedIds } = collectCompactableToolIds(messages)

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

  // Also preserve pinned IDs (repetition detection)
  for (const id of pinnedIds) {
    keepSet.add(id)
  }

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

  // --- Phase 3: Track cleared command keys + circuit breaker ---
  for (const id of clearSet) {
    const useBlock = toolUseMap.get(id)
    const key = extractCommandKey(useBlock)
    if (key) {
      const count = (clearedCommandKeys.get(key) || 0) + 1
      clearedCommandKeys.set(key, count)
      if (count >= 3) {
        writeLog([
          `WARNING: command cleared ${count}x (possible loop): ${key.substring(0, 120)}`,
        ])
      }
    }
  }

  // --- Phase 1: Clear tool results (now async for outline generation) ---
  const phase1Messages = clearSet.size > 0
    ? await clearToolResults(messages, clearSet, toolUseMap)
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
        ` results_cleared=${clearSet.size} inputs_cleared=${inputClearSet.size}` +
        ` pinned=${pinnedIds.size}`,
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
    if (pinnedIds.size > 0) {
      for (const id of pinnedIds) {
        const useBlock = toolUseMap.get(id)
        const key = extractCommandKey(useBlock)
        lines.push(`  PINNED ${id} ${useBlock?.name} key=${key?.substring(0, 80)}`)
      }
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
