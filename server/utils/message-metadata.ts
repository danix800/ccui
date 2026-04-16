/**
 * Shared utilities for handling message metadata markers.
 *
 * Messages routed through sessions.ts may have injected metadata:
 * - `<!-- sender-type:user|master|session -->` (inside <system-reminder>, or legacy prefix)
 * - `<!-- session-identity:role session=xxx project=yyy -->` (inside <system-reminder>)
 * - Legacy `<!-- session-identity:parent|child|master-start -->...end -->` blocks
 * - Legacy `[AI Master] ` prefix
 * - `<!-- ccui-mid:UUID -->` client message ID marker (inside <system-reminder>, core.ts)
 * - `<knowledge>` catalog blocks (inside <system-reminder>, core.ts)
 * - Legacy `<shared-knowledge-catalog>` blocks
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
 * 1. `<!-- sender-type:user|master|session -->` at start of text (legacy)
 * 2. `<!-- session-identity:parent|child|master-start -->...end -->` blocks (legacy)
 * 3. Legacy `[AI Master] ` prefix
 * 4. `<system-reminder>` blocks (contain CCUI metadata: sender-type, identity, ccui-mid, knowledge)
 */
export function stripMessageMetadata(text: string): string {
  // 1. Remove sender-type prefix (legacy format, at start of text)
  let result = text.replace(/^<!-- sender-type:(?:user|master|session) -->/, '');

  // 2. Remove session identity blocks (legacy multi-line format)
  result = result.replace(
    /<!-- session-identity:(?:parent|child|master)-start -->[\s\S]*?<!-- session-identity:(?:parent|child|master)-end -->/g,
    ''
  );

  // 3. Remove legacy AI Master prefix
  if (result.startsWith('[AI Master] ')) {
    result = result.slice('[AI Master] '.length);
  }

  // 4. Remove all <system-reminder> blocks (CCUI metadata: knowledge, ccui-mid, sender-type, identity)
  result = result.replace(/\n?<system-reminder>[\s\S]*?<\/system-reminder>/g, '');

  return result.trim();
}

/**
 * Truncate an app-session ID to a short display form (first 12 chars).
 * Passthrough for IDs that don't match the `app-` prefix or are already short.
 */
export function shortSessionId(sid: string): string {
  return sid.startsWith('app-') && sid.length > 12 ? sid.slice(0, 12) : sid;
}
