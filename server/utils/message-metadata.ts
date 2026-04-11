/**
 * Shared utilities for handling message metadata markers.
 *
 * Messages routed through sessions.ts may have injected metadata:
 * - `<!-- sender-type:user|master|session -->` prefix (sessions.ts:498,759)
 * - `<!-- session-identity:parent|child|master-start -->...<!-- session-identity:...-end -->` blocks
 *   (injected by MCP server.py:277 and sessions.ts:750)
 * - Legacy `[AI Master] ` prefix
 *
 * These markers are useful for routing/display but must be stripped before:
 * - Displaying message content to users (claude-sessions.ts)
 * - Extracting keywords for FTS matching (knowledge-injection.ts)
 * - Any other content analysis
 */

/**
 * Strip sender-type markers, identity blocks, and legacy AI Master prefix from message text.
 *
 * Removes:
 * 1. `<!-- sender-type:user|master|session -->` at start of text
 * 2. `<!-- session-identity:parent|child|master-start -->...<!-- session-identity:...-end -->` blocks
 * 3. Legacy `[AI Master] ` prefix
 */
export function stripMessageMetadata(text: string): string {
  // 1. Remove sender-type prefix
  let result = text.replace(/^<!-- sender-type:(?:user|master|session) -->/, '');

  // 2. Remove session identity blocks (parent/child/master)
  result = result.replace(
    /<!-- session-identity:(?:parent|child|master)-start -->[\s\S]*?<!-- session-identity:(?:parent|child|master)-end -->/g,
    ''
  );

  // 3. Remove legacy AI Master prefix
  if (result.startsWith('[AI Master] ')) {
    result = result.slice('[AI Master] '.length);
  }

  return result.trim();
}
