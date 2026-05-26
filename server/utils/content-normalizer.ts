import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface NormalizationResult {
  normalized: string;
  changed: boolean;
}

// Relative date patterns with day offsets from reference date
const RELATIVE_DATE_PATTERNS: Array<{
  pattern: RegExp;
  offsetDays: () => number;
}> = [
  // Chinese
  { pattern: /今天/g, offsetDays: () => 0 },
  { pattern: /昨天/g, offsetDays: () => -1 },
  { pattern: /前天/g, offsetDays: () => -2 },
  { pattern: /上周/g, offsetDays: () => -7 },
  { pattern: /本周|这周/g, offsetDays: () => 0 },
  { pattern: /上个月/g, offsetDays: () => -30 },
  // English
  { pattern: /\byesterday\b/gi, offsetDays: () => -1 },
  { pattern: /\btoday\b/gi, offsetDays: () => 0 },
  { pattern: /\blast week\b/gi, offsetDays: () => -7 },
  { pattern: /\bthis week\b/gi, offsetDays: () => 0 },
  { pattern: /\blast month\b/gi, offsetDays: () => -30 },
  { pattern: /\bthe other day\b/gi, offsetDays: () => -3 },
];

/**
 * Convert relative dates in content to absolute dates (YYYY-MM-DD).
 * Uses referenceDate (typically entry's updatedAt) as the baseline.
 */
export function normalizeRelativeDates(
  content: string,
  referenceDate: string | Date
): NormalizationResult {
  const ref = typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate;
  let result = content;
  let changed = false;

  for (const { pattern, offsetDays } of RELATIVE_DATE_PATTERNS) {
    // Reset lastIndex for global patterns
    pattern.lastIndex = 0;
    result = result.replace(pattern, () => {
      const offset = offsetDays();
      const date = new Date(ref);
      date.setDate(date.getDate() + offset);
      const formatted = date.toISOString().slice(0, 10); // YYYY-MM-DD
      changed = true;
      log.debug('Normalized relative date', { original: pattern.source, resolved: formatted });
      return formatted;
    });
  }

  return { normalized: result, changed };
}
