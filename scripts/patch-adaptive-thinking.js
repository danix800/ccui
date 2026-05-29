/**
 * Patch: Extend adaptive thinking support to newer models in Claude Agent SDK cli.js
 *
 * SDK 0.2.110's cli.js has two hardcoded model checks that don't recognize opus-4-7/sonnet-4-7:
 *
 * 1. Model normalizer (eX): Maps model names to canonical forms. It checks
 *    "claude-opus-4-6" before the generic "claude-opus-4" catch-all, but has no
 *    entry for "claude-opus-4-7" — so "claude-opus-4-7" gets normalized to
 *    "claude-opus-4", losing the version info.
 *
 * 2. Adaptive thinking check (qh8): Checks the normalized model name for
 *    "opus-4-6" or "sonnet-4-6". Since opus-4-7 is normalized to "claude-opus-4",
 *    it falls through to the generic "opus" check which returns false.
 *
 * Both patches are needed: eX must preserve the full name, and qh8 must
 * recognize it for adaptive thinking.
 *
 * Run via: node scripts/patch-adaptive-thinking.js
 */

import { readFileSync, writeFileSync, existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const CLI_PATH = resolve(__dirname, '../node_modules/@anthropic-ai/claude-agent-sdk/cli.js')

// Patch 1: Model normalizer — add opus-4-7/sonnet-4-7 before the generic opus-4/sonnet-4 catch-all
const NORM_OLD_OPUS = 'if(q.includes("claude-opus-4-1"))return"claude-opus-4-1";if(q.includes("claude-opus-4"))'
const NORM_NEW_OPUS = 'if(q.includes("claude-opus-4-1"))return"claude-opus-4-1";if(q.includes("claude-opus-4-7"))return"claude-opus-4-7";if(q.includes("claude-opus-4"))'

const NORM_OLD_SONNET = 'if(q.includes("claude-sonnet-4-5"))return"claude-sonnet-4-5";if(q.includes("claude-sonnet-4"))'
const NORM_NEW_SONNET = 'if(q.includes("claude-sonnet-4-5"))return"claude-sonnet-4-5";if(q.includes("claude-sonnet-4-7"))return"claude-sonnet-4-7";if(q.includes("claude-sonnet-4"))'

// Patch 2: Adaptive thinking check — add opus-4-7/sonnet-4-7
const THINK_OLD = 'if(_.includes("opus-4-6")||_.includes("sonnet-4-6"))return!0'
const THINK_NEW = 'if(_.includes("opus-4-6")||_.includes("sonnet-4-6")||_.includes("opus-4-7")||_.includes("sonnet-4-7"))return!0'

const MARKER = '/* ccui-patched-adaptive-thinking */'

function patch() {
  if (!existsSync(CLI_PATH)) {
    console.error('patch-adaptive-thinking: cli.js not found at:', CLI_PATH)
    process.exit(1)
  }

  let code = readFileSync(CLI_PATH, 'utf-8')

  if (code.includes(MARKER)) {
    console.log('patch-adaptive-thinking: already patched')
    return
  }

  // Verify all targets exist
  const missing = []
  if (!code.includes(NORM_OLD_OPUS)) missing.push('model normalizer (opus)')
  if (!code.includes(NORM_OLD_SONNET)) missing.push('model normalizer (sonnet)')
  // THINK_OLD may already be partially patched from prior runs
  const needThinkPatch = code.includes(THINK_OLD) && !code.includes(THINK_NEW)

  if (missing.length > 0) {
    console.error('patch-adaptive-thinking: target patterns not found:', missing.join(', '))
    console.error('SDK version may have changed — check cli.js manually')
    process.exit(1)
  }

  // Apply patches
  code = code.replace(NORM_OLD_OPUS, NORM_NEW_OPUS)
  code = code.replace(NORM_OLD_SONNET, NORM_NEW_SONNET)
  if (needThinkPatch) {
    code = code.replace(THINK_OLD, THINK_NEW)
  }

  // Add marker at the end
  code += '\n' + MARKER + '\n'

  writeFileSync(CLI_PATH, code, 'utf-8')
  console.log('patch-adaptive-thinking: patched cli.js — opus-4-7/sonnet-4-7 model normalization + adaptive thinking')
}

patch()
