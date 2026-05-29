/**
 * Patch: Tool result clearing (microcompact) — DISABLED in SDK 0.3.x
 *
 * Status: temporarily disabled, files retained for future restoration.
 *
 * Background
 * ----------
 * SDK 0.2.x shipped microcompactMessages (qc) but with DCE'd no-op body. The
 * original patch injected a stub into cli.js that delegated to ccui-qc.mjs,
 * which implemented our project-specific size-aware variant on top of the
 * official message structure.
 *
 * SDK 0.3.x ships microcompact natively in the Bun-compiled binary
 * (tengu_time_based_microcompact + "[Old tool result content cleared]" are
 * present and active). The native version uses the upstream time-based
 * algorithm — it does NOT include our project's customizations:
 *
 *   1. Page-out large tool results to .claude-code-ui/tool-results/<id>.txt
 *      (the "stored at" suffix on the cleared message)
 *   2. Tool input compression (Phase 2 of ccui-qc.mjs)
 *   3. CCUI_PATHCHED_TOOL_USE_CLEAN_* env vars for threshold tuning
 *
 * Decision (2026-05-29): observe native microcompact behavior for a while
 * before deciding whether to port the customizations forward. The patch
 * script and ccui-qc.mjs are retained so we can restore quickly if needed.
 *
 * To restore: add `node scripts/patch-clear-tool-uses.js` back into the
 * package.json postinstall chain AND rewrite this script to patch the native
 * binary instead of cli.js (the old cli.js-based stub is no longer applicable;
 * a 0.3.x port would need to hook the binary directly and then ad-hoc re-sign,
 * mirroring patch-mcp-description-limit.js).
 */

console.log(
  '✓ patch-clear-tool-uses: skipped (SDK 0.3.x native microcompact in use; project customizations temporarily disabled)'
)
