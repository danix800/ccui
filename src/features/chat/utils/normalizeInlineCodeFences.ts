/**
 * Normalize markdown text where providers mistakenly wrap short inline code with single-line triple fences.
 * Only convert fences that do NOT contain any newline to avoid touching real code blocks.
 */
export function normalizeInlineCodeFences(text: string): string {
  if (!text || typeof text !== 'string') return text;
  try {
    // ```code```  -> `code`
    // Use [ \t]* (not \s*) so the match cannot bridge across newlines into adjacent blocks.
    // Disallow backticks in the capture to prevent swallowing a closing fence of a prior block.
    return text.replace(/```[ \t]*([^\n\r`]+?)[ \t]*```/g, '`$1`');
  } catch {
    return text;
  }
}
