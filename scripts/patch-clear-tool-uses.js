/**
 * Patch: Tool result clearing (microcompact) — NO-OP since SDK 0.3.x
 *
 * Previously, this script injected a custom microcompact stub into cli.js
 * that redirected to scripts/ccui-qc.mjs for size-aware tool result clearing.
 *
 * Since SDK 0.3.x, the CLI ships as a native binary that already implements
 * tool result clearing natively (using the same "[Old tool result content
 * cleared]" message). The bundled cli.js no longer exists, and the compaction
 * logic runs inside the native binary — there's nothing to patch.
 *
 * This script is kept as a no-op so the postinstall chain doesn't break.
 * The ccui-qc.mjs file is retained for reference but no longer loaded at runtime.
 */

console.log(
  '✓ patch-clear-tool-uses: skipped (SDK 0.3.x native binary handles tool result clearing)'
)
