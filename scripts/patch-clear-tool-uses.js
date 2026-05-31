/**
 * Patch: Re-enable client-side microcompact in Claude Agent SDK cli.js
 *
 * Injects a minimal stub into qc() (microcompactMessages) that dynamically
 * loads the real implementation from scripts/ccui-qc.mjs — a readable,
 * self-contained file that can be edited without re-patching cli.js.
 *
 * Stub injected into cli.js:
 *   async function qc(q,K,_){pW4();qc.__m=qc.__m||(qc.__m=import("PATH"));return(await qc.__m).default(q,K,_)}
 *
 * Configuration (read at runtime by ccui-qc.mjs, not at patch time):
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_TRIGGER_THRESHOLD  (default 40)
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_KEEP_RECENT        (default 30)
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_MIN_TOKENS         (default 2000)
 *   CCUI_PATHCHED_TOOL_USE_CLEAN_DEBUG              (if set, writes debug log)
 *
 * Run via: node scripts/patch-clear-tool-uses.js
 * Or automatically via postinstall: "postinstall": "node scripts/patch-clear-tool-uses.js"
 */

import { readFileSync, writeFileSync, existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const CLI_PATH = resolve(__dirname, '../node_modules/@anthropic-ai/claude-agent-sdk/cli.js')
const QC_MJS_PATH = resolve(__dirname, 'ccui-qc.mjs')

// Unique marker: if this string appears inside qc(), the stub is already present
const STUB_MARKER = 'ccui-qc.mjs'

// The qc function signature (shared across original, old patches, and our stub)
const QC_FUNC_START = 'async function qc(q,K,_){'

/**
 * Build the stub function body to inject into cli.js.
 * pW4() is the original pre-flight call preserved from the DCE'd no-op.
 * qc.__m caches the imported module Promise so the file is loaded only once,
 * even under concurrent calls (both see the same pending Promise and await it).
 */
function buildStub(qcMjsAbsPath) {
  // Use JSON.stringify to produce a correctly escaped string literal for the path
  const pathLiteral = JSON.stringify(qcMjsAbsPath)
  return (
    `async function qc(q,K,_){` +
    `pW4();` +
    `qc.__m=qc.__m||(qc.__m=import(${pathLiteral}));` +
    `return(await qc.__m).default(q,K,_)` +
    `}`
  )
}

/**
 * Find the qc() function in the bundle and replace it using brace-depth
 * matching. Handles the original DCE'd no-op, the old QW4-based patch, the
 * old kR8-based patch, and any future variants — as long as the signature
 * async function qc(q,K,_){ is present.
 */
function replaceQCFunction(code, replacement) {
  const idx = code.indexOf(QC_FUNC_START)
  if (idx === -1) return null

  // Walk forward tracking brace depth to find the function's closing brace
  let depth = 0
  let end = -1
  for (let i = idx; i < code.length; i++) {
    if (code[i] === '{') depth++
    else if (code[i] === '}') {
      depth--
      if (depth === 0) {
        end = i + 1
        break
      }
    }
  }

  if (end === -1) return null
  return code.slice(0, idx) + replacement + code.slice(end)
}

function patch() {
  if (!existsSync(CLI_PATH)) {
    console.error('❌ cli.js not found at:', CLI_PATH)
    process.exit(1)
  }

  if (!existsSync(QC_MJS_PATH)) {
    console.error('❌ ccui-qc.mjs not found at:', QC_MJS_PATH)
    console.error('   Expected alongside this script in scripts/')
    process.exit(1)
  }

  let code = readFileSync(CLI_PATH, 'utf-8')

  // Check if already patched with the current stub (path may differ across installs)
  if (code.includes(STUB_MARKER)) {
    console.log('✓ cli.js already patched (ccui-qc.mjs stub present)')
    return
  }

  if (!code.includes(QC_FUNC_START)) {
    console.error('❌ Cannot find qc() in cli.js. The SDK version may have changed.')
    process.exit(1)
  }

  const stub = buildStub(QC_MJS_PATH)
  const newCode = replaceQCFunction(code, stub)

  if (newCode === null) {
    console.error('❌ Failed to parse qc() function boundaries in cli.js.')
    process.exit(1)
  }

  writeFileSync(CLI_PATH, newCode, 'utf-8')
  console.log('✓ Patched cli.js: qc() → ccui-qc.mjs stub')
  console.log('  implementation:', QC_MJS_PATH)
  console.log('  config: read at runtime from CCUI_PATHCHED_TOOL_USE_CLEAN_* env vars')
  console.log('  debug:  set CCUI_PATHCHED_TOOL_USE_CLEAN_DEBUG to enable logging')
}

patch()
