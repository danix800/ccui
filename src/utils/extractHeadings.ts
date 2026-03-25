export interface HeadingItem {
  level: number;
  text: string;
  id: string;
}

/**
 * Convert heading text to a URL-safe slug id.
 * Supports Chinese characters and special characters.
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\-_]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Extract plain text from React children nodes.
 */
export function extractTextFromChildren(children: React.ReactNode): string {
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(extractTextFromChildren).join('');
  if (children && typeof children === 'object' && 'props' in children) {
    return extractTextFromChildren(
      (children as { props: { children?: React.ReactNode } }).props.children
    );
  }
  return '';
}

/**
 * Extract headings from markdown text.
 * Returns a list of HeadingItem with level, text, and unique id.
 */
export function extractHeadings(markdown: string): HeadingItem[] {
  const headingRegex = /^(#{1,6})\s+(.+)$/gm;
  const headings: HeadingItem[] = [];
  const idCounts = new Map<string, number>();

  let match;
  while ((match = headingRegex.exec(markdown)) !== null) {
    const level = match[1].length;
    const text = match[2].trim();
    let id = slugify(text);

    // Handle duplicate ids
    const count = idCounts.get(id) ?? 0;
    if (count > 0) {
      id = `${id}-${count}`;
    }
    idCounts.set(id.replace(/-\d+$/, ''), (idCounts.get(id.replace(/-\d+$/, '')) ?? 0) + 1);

    headings.push({ level, text, id });
  }

  return headings;
}
