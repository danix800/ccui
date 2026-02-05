/**
 * HTML utilities
 */

/**
 * Decode HTML entities in a string
 * @param {string} str - String containing HTML entities
 * @returns {string} Decoded string
 */
export function decodeHtmlEntities(str) {
  if (typeof str !== 'string') return str;

  const textArea = document.createElement('textarea');
  textArea.innerHTML = str;
  return textArea.value;
}