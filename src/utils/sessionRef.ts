/**
 * Canonical session-reference markdown produced by both the `*` mention picker
 * (see `useSessionMentions.addMention`) and the sidebar context-menu "Copy
 * session reference" action (see `SessionItem.handleCopySessionRef`).
 *
 * Output format: `*[<label>](<projectPath>::<id>)`
 *
 * `label` is `title` with brackets/newlines stripped, trimmed, and truncated
 * to 20 chars with an ellipsis. Matches the regex in
 * `TextareaWithHighlight` / `Markdown.tsx` for chip rendering.
 */
export function formatSessionRef({
  id,
  projectPath,
  title,
}: {
  id: string;
  projectPath: string;
  title: string;
}): string {
  const safeTitle = title.replace(/[\r\n[\]]+/g, ' ').trim();
  const label = safeTitle.length > 20 ? `${safeTitle.slice(0, 20)}...` : safeTitle;
  return `*[${label}](${projectPath}::${id})`;
}
