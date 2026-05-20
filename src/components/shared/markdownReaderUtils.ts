const MD_EXTENSIONS = new Set(['.md', '.mdx']);

export function isMarkdownFile(filePath: string): boolean {
  const ext = filePath.toLowerCase().match(/\.[^.]+$/)?.[0] ?? '';
  return MD_EXTENSIONS.has(ext);
}

/**
 * Strip `cat -n` style line number prefixes from Read tool output.
 * Format: optional whitespace, digits, then a tab — e.g. "     1\tactual content"
 */
export function stripLineNumbers(text: string): string {
  return text.replace(/^\s*\d+\t/gm, '');
}
