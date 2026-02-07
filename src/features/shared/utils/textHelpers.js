/**
 * Common text utilities used across features
 */

/**
 * Format character count for display
 * @param {string} text - Text to count
 * @param {string} label - Label to show (default: "chars")
 * @returns {string} Formatted character count
 */
export function formatCharCount(text = '', label = 'chars') {
  return `${text.length} ${label}`;
}

/**
 * Truncate text to a maximum length
 * @param {string} text - Text to truncate
 * @param {number} maxLength - Maximum length
 * @param {string} suffix - Suffix to add when truncated (default: "...")
 * @returns {string} Truncated text
 */
export function truncateText(text = '', maxLength = 100, suffix = '...') {
  if (text.length <= maxLength) {
    return text;
  }
  return text.substring(0, maxLength - suffix.length) + suffix;
}

/**
 * Capitalize the first letter of a string
 * @param {string} str - String to capitalize
 * @returns {string} Capitalized string
 */
export function capitalize(str = '') {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Convert camelCase to kebab-case
 * @param {string} str - String to convert
 * @returns {string} kebab-case string
 */
export function camelToKebab(str = '') {
  return str.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

/**
 * Convert kebab-case to camelCase
 * @param {string} str - String to convert
 * @returns {string} camelCase string
 */
export function kebabToCamel(str = '') {
  return str.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
}

/**
 * Pluralize a word based on count
 * @param {number} count - Number to check
 * @param {string} singular - Singular form
 * @param {string} plural - Plural form (optional, defaults to singular + 's')
 * @returns {string} Pluralized word
 */
export function pluralize(count, singular, plural = null) {
  if (count === 1) {
    return singular;
  }
  return plural || (singular + 's');
}

/**
 * Format a count with pluralization
 * @param {number} count - Count to format
 * @param {string} singular - Singular word
 * @param {string} plural - Plural word (optional)
 * @returns {string} Formatted count with word
 */
export function formatCount(count, singular, plural = null) {
  return `${count} ${pluralize(count, singular, plural)}`;
}

/**
 * Clean whitespace from text (trim + normalize internal whitespace)
 * @param {string} text - Text to clean
 * @returns {string} Cleaned text
 */
export function cleanWhitespace(text = '') {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * Extract words from text for search/filtering
 * @param {string} text - Text to extract words from
 * @returns {string[]} Array of lowercase words
 */
export function extractWords(text = '') {
  return cleanWhitespace(text.toLowerCase())
    .split(/\W+/)
    .filter(word => word.length > 0);
}