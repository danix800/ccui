/**
 * Patch: Raise MAX_MCP_DESCRIPTION_LENGTH from 2048 → 8192 in Claude Code CLI
 *
 * Claude Code CLI caps MCP tool descriptions at 2048 chars, appending
 * "… [truncated]".  Our ccui_action facade docstring (~4-6KB) gets cut off.
 * This patch finds the minified constant (e.g. `mo6=2048`) by locating the
 * `"… [truncated]"` usage pattern and replaces 2048 with 8192.
 *
 * The variable name is mangled by the bundler and changes across versions,
 * so we use a pattern-based approach:
 *   1. Find `.slice(0,VAR)+"… [truncated]"` to learn the variable name
 *   2. Find `VAR=2048` in the surrounding context and replace with `VAR=8192`
 *
 * Run via:  node scripts/patch-mcp-description-limit.js
 * Or via postinstall alongside the other patches.
 */

import { readFileSync, writeFileSync, existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Try claude-agent-sdk first (our dependency), fall back to global @anthropic-ai/claude-code
const CANDIDATE_PATHS = [
  resolve(__dirname, '../node_modules/@anthropic-ai/claude-agent-sdk/cli.js'),
  resolve(__dirname, '../node_modules/@anthropic-ai/claude-code/cli.js'),
]

const OLD_LIMIT = 2048
const NEW_LIMIT = 8192
const TRUNCATION_MARKER = '\u2026 [truncated]' // "… [truncated]"

function patch() {
  // Find cli.js
  const cliPath = CANDIDATE_PATHS.find((p) => existsSync(p))
  if (!cliPath) {
    console.error('\u274C cli.js not found at any candidate path:')
    CANDIDATE_PATHS.forEach((p) => console.error('  ', p))
    process.exit(1)
  }

  let code = readFileSync(cliPath, 'utf-8')

  // Step 1: Find the variable name from usage pattern
  //   .slice(0,VAR)+"… [truncated]"
  const usagePattern = /\.slice\(0,(\w+)\)\+"\u2026 \[truncated\]"/
  const usageMatch = code.match(usagePattern)
  if (!usageMatch) {
    console.error('\u274C Cannot find truncation pattern in cli.js.')
    console.error('  Expected: .slice(0,VAR)+"\\u2026 [truncated]"')
    console.error('  The CLI version may have changed the truncation logic.')
    process.exit(1)
  }

  const varName = usageMatch[1]
  console.log(`  Found variable: ${varName}`)

  // Step 2: Find and replace VAR=2048 → VAR=8192
  const defPattern = new RegExp(`(${varName}=)${OLD_LIMIT}\\b`)
  const defMatch = code.match(defPattern)
  if (!defMatch) {
    // Maybe already patched?
    const alreadyPatched = new RegExp(`${varName}=${NEW_LIMIT}\\b`)
    if (alreadyPatched.test(code)) {
      console.log(`\u2713 Already patched: ${varName}=${NEW_LIMIT}`)
      return
    }
    console.error(`\u274C Cannot find ${varName}=${OLD_LIMIT} in cli.js.`)
    console.error('  The constant may have been inlined or restructured.')
    process.exit(1)
  }

  code = code.replace(defPattern, `$1${NEW_LIMIT}`)

  // Verify replacement
  if (!new RegExp(`${varName}=${NEW_LIMIT}\\b`).test(code)) {
    console.error('\u274C Replacement verification failed.')
    process.exit(1)
  }

  writeFileSync(cliPath, code, 'utf-8')
  console.log(`\u2713 Patched cli.js: ${varName}=${OLD_LIMIT} \u2192 ${varName}=${NEW_LIMIT}`)
  console.log(`  File: ${cliPath}`)
  console.log(`  MCP tool descriptions now allowed up to ${NEW_LIMIT} chars`)
}

patch()
