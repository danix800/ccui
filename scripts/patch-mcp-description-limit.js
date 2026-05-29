/**
 * Patch: Raise MAX_MCP_DESCRIPTION_LENGTH from 2048 → 9999 in Claude Code CLI
 *
 * Claude Code CLI caps MCP tool descriptions at 2048 chars, appending
 * "… [truncated]".  Our ccui_action facade docstring (~9KB) gets cut off.
 *
 * SDK 0.2.x: the limit lived in a minified JS file (cli.js).
 * SDK 0.3.x: the CLI is a native binary (Bun-compiled) and the limit is
 *   embedded as a JS constant in the binary's text section (e.g. `lXH=2048`).
 *
 * This script patches the native binary directly:
 *   1. Locate the platform-specific binary
 *   2. Find the pattern `=2048` preceded by a short identifier and followed
 *      by a non-digit (to avoid false positives)
 *   3. Replace 2048 with 9999 (same byte length — safe in-place replacement)
 *
 * Run via:  node scripts/patch-mcp-description-limit.js
 * Or via postinstall alongside the other patches.
 */

import { readFileSync, writeFileSync, existsSync } from 'fs'
import { execFileSync } from 'child_process'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const OLD_LIMIT = 2048
const NEW_LIMIT = 9999

/**
 * Resolve the native binary path for the current platform/arch.
 * SDK 0.3.x ships platform-specific packages with a `claude` binary.
 */
function findBinaryPath() {
  const platform = process.platform // 'darwin', 'linux', 'win32'
  const arch = process.arch // 'x64', 'arm64'
  const suffix = platform === 'win32' ? '.exe' : ''

  const pkgName = `@anthropic-ai/claude-agent-sdk-${platform}-${arch}`
  const binaryPath = resolve(
    __dirname,
    `../node_modules/${pkgName}/claude${suffix}`
  )

  if (existsSync(binaryPath)) {
    return binaryPath
  }

  return null
}

/**
 * Legacy: check for cli.js (SDK 0.2.x) — if present, use the old JS patching approach.
 */
function findCliJs() {
  const candidates = [
    resolve(__dirname, '../node_modules/@anthropic-ai/claude-agent-sdk/cli.js'),
    resolve(__dirname, '../node_modules/@anthropic-ai/claude-code/cli.js'),
  ]
  return candidates.find((p) => existsSync(p)) || null
}

/**
 * SDK 0.2.x approach: patch the JS file using regex.
 */
function patchCliJs(cliPath) {
  let code = readFileSync(cliPath, 'utf-8')

  // Find the variable name from usage pattern: .slice(0,VAR)+"… [truncated]"
  const usagePattern = /\.slice\(0,(\w+)\)\+"(?:\\u2026|\u2026) \[truncated\]"/
  const usageMatch = code.match(usagePattern)
  if (!usageMatch) {
    console.error('❌ Cannot find truncation pattern in cli.js.')
    process.exit(1)
  }

  const varName = usageMatch[1]
  console.log(`  Found variable: ${varName}`)

  const defPattern = new RegExp(`(${varName}=)${OLD_LIMIT}\\b`)
  const defMatch = code.match(defPattern)
  if (!defMatch) {
    const alreadyPatched = new RegExp(`${varName}=${NEW_LIMIT}\\b`)
    if (alreadyPatched.test(code)) {
      console.log(`✓ Already patched: ${varName}=${NEW_LIMIT}`)
      return
    }
    console.error(`❌ Cannot find ${varName}=${OLD_LIMIT} in cli.js.`)
    process.exit(1)
  }

  code = code.replace(defPattern, `$1${NEW_LIMIT}`)
  writeFileSync(cliPath, code, 'utf-8')
  console.log(
    `✓ Patched cli.js: ${varName}=${OLD_LIMIT} → ${varName}=${NEW_LIMIT}`
  )
}

/**
 * SDK 0.3.x approach: binary-patch the native `claude` executable.
 *
 * The Bun-compiled binary contains the JS source as embedded text.
 * The constant appears as e.g. `lXH=2048` — a short mangled identifier
 * followed by `=2048`.
 *
 * Strategy: find `.slice(0,VAR)+"… [truncated]"` usage patterns in the
 * binary text, extract the variable name, then locate and patch the
 * `VAR=2048` definition. This mirrors the SDK 0.2.x approach but operates
 * on the binary's embedded JS source rather than a standalone file.
 *
 * IMPORTANT: The binary contains multi-byte sequences, so character indices
 * in decoded strings don't match byte offsets. We use the decoded text only
 * to discover the variable name, then search/replace on raw bytes.
 */
function patchBinary(binaryPath) {
  const data = readFileSync(binaryPath)
  const textView = data.toString('utf-8')

  // Step 1: Find the variable name from the usage pattern.
  // The description truncation code looks like:
  //   D.length>VAR?D.slice(0,VAR)+"… [truncated]":D
  // In the binary, \u2026 may appear as the literal char or as the escape sequence.
  const usagePattern = /\.slice\(0,(\w+)\)\+"(?:\\u2026|\u2026) \[truncated\]"/
  const usageMatch = textView.match(usagePattern)

  if (!usageMatch) {
    console.error('❌ Cannot find truncation pattern in native binary.')
    console.error('  Expected: .slice(0,VAR)+"… [truncated]"')
    console.error('  The binary structure may have changed.')
    process.exit(1)
  }

  const varName = usageMatch[1]
  console.log(`  Found variable: ${varName}`)

  // Step 2: Search for the byte pattern VAR=2048 in the raw buffer.
  // Require a non-alphanumeric byte before the variable name to avoid
  // false positives (e.g. "toVAR=2048"). Both the search target and the
  // variable name are pure ASCII, so byte search is safe.
  const oldBytes = Buffer.from(`${varName}=${OLD_LIMIT}`)
  const newBytes = Buffer.from(`${varName}=${NEW_LIMIT}`)

  if (oldBytes.length !== newBytes.length) {
    console.error(
      `❌ Byte length mismatch: ${oldBytes.length} vs ${newBytes.length}`
    )
    console.error('  Cannot safely patch binary in-place.')
    process.exit(1)
  }

  // Find all occurrences of the old pattern in the raw buffer
  let defOffset = -1
  let searchPos = 0
  while (searchPos < data.length) {
    const idx = data.indexOf(oldBytes, searchPos)
    if (idx === -1) break

    // Check that the byte before is not an alphanumeric or underscore
    // (i.e., it must be a word boundary on the left)
    if (idx > 0) {
      const prevByte = data[idx - 1]
      const prevChar = String.fromCharCode(prevByte)
      if (/\w/.test(prevChar)) {
        // False positive — part of a longer identifier
        searchPos = idx + 1
        continue
      }
    }

    defOffset = idx
    break
  }

  if (defOffset === -1) {
    // Check if already patched
    const patchedBytes = Buffer.from(`${varName}=${NEW_LIMIT}`)
    let patchedOffset = 0
    while (patchedOffset < data.length) {
      const idx = data.indexOf(patchedBytes, patchedOffset)
      if (idx === -1) break
      if (idx > 0) {
        const prevByte = data[idx - 1]
        const prevChar = String.fromCharCode(prevByte)
        if (/\w/.test(prevChar)) {
          patchedOffset = idx + 1
          continue
        }
      }
      console.log(`✓ Already patched: ${varName}=${NEW_LIMIT} in native binary`)
      return
    }

    console.error(`❌ Cannot find ${varName}=${OLD_LIMIT} in native binary.`)
    console.error('  The constant may have been inlined or restructured.')
    process.exit(1)
  }

  // Step 3: Perform the replacement at the byte offset
  newBytes.copy(data, defOffset)

  // Verify
  const verify = data.subarray(defOffset, defOffset + newBytes.length)
  if (!verify.equals(newBytes)) {
    console.error('❌ Binary patch verification failed.')
    process.exit(1)
  }

  writeFileSync(binaryPath, data)
  console.log(
    `✓ Patched native binary: ${varName}=${OLD_LIMIT} → ${varName}=${NEW_LIMIT}`
  )
  console.log(`  File: ${binaryPath}`)
  console.log(`  MCP tool descriptions now allowed up to ${NEW_LIMIT} chars`)

  // macOS requires re-signing after binary modification, otherwise the kernel
  // will SIGKILL the process when it touches a modified page (code signature
  // mismatch). Ad-hoc sign is sufficient for local execution.
  if (process.platform === 'darwin') {
    try {
      execFileSync('codesign', ['--force', '--sign', '-', binaryPath], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      console.log('  ✓ Re-signed (ad-hoc) for macOS code signature validation')
    } catch (err) {
      console.error('❌ Failed to re-sign binary on macOS:', err.message)
      console.error('  The binary will be SIGKILL-ed by the kernel at runtime.')
      console.error('  Manual fix: codesign --force --sign - "' + binaryPath + '"')
      process.exit(1)
    }
  }
}

function patch() {
  // Try SDK 0.2.x (cli.js) first
  const cliJsPath = findCliJs()
  if (cliJsPath) {
    console.log('  Using SDK 0.2.x approach (cli.js)')
    patchCliJs(cliJsPath)
    return
  }

  // SDK 0.3.x: patch the native binary
  const binaryPath = findBinaryPath()
  if (!binaryPath) {
    console.error('❌ Native binary not found.')
    console.error(
      `  Expected: @anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`
    )
    console.error(
      '  Install the SDK with: npm install @anthropic-ai/claude-agent-sdk'
    )
    process.exit(1)
  }

  console.log('  Using SDK 0.3.x approach (native binary)')
  patchBinary(binaryPath)
}

patch()
