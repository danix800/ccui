/**
 * Shared utilities for handling message metadata markers.
 *
 * Messages routed through sessions.ts may have injected metadata:
 * - `<!-- sender-type:user|master|session -->` prefix (sessions.ts:498,759)
 * - `<!-- session-identity:parent|child|master-start -->...<!-- session-identity:...-end -->` blocks
 *   (injected by MCP server.py:277 and sessions.ts:750)
 * - Legacy `[AI Master] ` prefix
 * - `<!-- ccui-mid:UUID -->` client message ID marker (inside <system-reminder>, core.ts)
 * - `<system-reminder>...<shared-knowledge-catalog>...</shared-knowledge-catalog>...</system-reminder>`
 *   knowledge catalog blocks (core.ts)
 *
 * These markers are useful for routing/display but must be stripped before:
 * - Displaying message content to users (claude-sessions.ts)
 * - Extracting keywords for FTS matching (knowledge-injection.ts)
 * - Any other content analysis
 *
 * See also: src/utils/messageConverter.ts (frontend extraction, same patterns)
 */

/**
 * Strip sender-type markers, identity blocks, knowledge catalog, and legacy AI Master prefix
 * from message text.
 *
 * Removes:
 * 1. `<!-- sender-type:user|master|session -->` at start of text
 * 2. `<!-- session-identity:parent|child|master-start -->...<!-- session-identity:...-end -->` blocks
 * 3. Legacy `[AI Master] ` prefix
 * 4. `<system-reminder>` blocks containing `<shared-knowledge-catalog>` (includes ccui-mid inside)
 * 5. Standalone `<!-- ccui-mid:UUID -->` marker (legacy format, before it was moved into system-reminder)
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

  // 4. Remove <system-reminder> blocks containing knowledge catalog (ccui-mid is inside)
  result = result.replace(
    /\n?<system-reminder>\s*\n?(?:<!-- ccui-mid:[\w-]+ -->\s*\n?)?<shared-knowledge-catalog[\s\S]*?<\/shared-knowledge-catalog>\s*\n?<\/system-reminder>/g,
    ''
  );

  // 5. Remove standalone ccui-mid marker (legacy format, before moved into system-reminder)
  result = result.replace(/^<!-- ccui-mid:[a-f0-9-]+ -->\n?/, '');

  return result.trim();
}
