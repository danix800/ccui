/**
 * Common text utilities used across features
 */

/**
 * Format character count for display
 * @param text - Text to count
 * @param label - Label to show (default: "chars")
 * @returns Formatted character count
 */
export function formatCharCount(text: string = '', label: string = 'chars'): string {
  return `${text.length} ${label}`;
}

/**
 * Truncate text to a maximum length
 * @param text - Text to truncate
 * @param maxLength - Maximum length
 * @param suffix - Suffix to add when truncated (default: "...")
 * @returns Truncated text
 */
export function truncateText(
  text: string = '',
  maxLength: number = 100,
  suffix: string = '...'
): string {
  if (text.length <= maxLength) {
    return text;
  }
  return text.substring(0, maxLength - suffix.length) + suffix;
}

/**
 * Capitalize the first letter of a string
 * @param str - String to capitalize
 * @returns Capitalized string
 */
export function capitalize(str: string = ''): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Convert camelCase to kebab-case
 * @param str - String to convert
 * @returns kebab-case string
 */
export function camelToKebab(str: string = ''): string {
  return str.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

/**
 * Convert kebab-case to camelCase
 * @param str - String to convert
 * @returns camelCase string
 */
export function kebabToCamel(str: string = ''): string {
  return str.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
}

/**
 * Pluralize a word based on count
 * @param count - Number to check
 * @param singular - Singular form
 * @param plural - Plural form (optional, defaults to singular + 's')
 * @returns Pluralized word
 */
export function pluralize(count: number, singular: string, plural: string | null = null): string {
  if (count === 1) {
    return singular;
  }
  return plural || singular + 's';
}

/**
 * Format a count with pluralization
 * @param count - Count to format
 * @param singular - Singular word
 * @param plural - Plural word (optional)
 * @returns Formatted count with word
 */
export function formatCount(count: number, singular: string, plural: string | null = null): string {
  return `${count} ${pluralize(count, singular, plural)}`;
}

/**
 * Clean whitespace from text (trim + normalize internal whitespace)
 * @param text - Text to clean
 * @returns Cleaned text
 */
export function cleanWhitespace(text: string = ''): string {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * Extract words from text for search/filtering
 * @param text - Text to extract words from
 * @returns Array of lowercase words
 */
export function extractWords(text: string = ''): string[] {
  return cleanWhitespace(text.toLowerCase())
    .split(/\W+/)
    .filter((word) => word.length > 0);
}
