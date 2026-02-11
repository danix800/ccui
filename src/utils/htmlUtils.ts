/**
 * HTML utilities
 */

/**
 * Decode HTML entities in a string
 */
export function decodeHtmlEntities(str: string): string {
  if (typeof str !== 'string') return str;

  const textArea = document.createElement('textarea');
  textArea.innerHTML = str;
  return textArea.value;
}
