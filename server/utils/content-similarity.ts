/**
 * Shared content similarity utilities for knowledge hygiene.
 */

/** Merge threshold: Jaccard >= 0.6 means duplicate → auto-merge */
export const MERGE_THRESHOLD = 0.6;

/** Conflict window lower bound: Jaccard in [0.3, 0.6) → potential conflict */
export const CONFLICT_LOWER = 0.3;

/**
 * Compute word-level Jaccard similarity between two strings.
 * Returns a number in [0, 1].
 */
export function contentSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
  const wordsB = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
  const intersection = new Set([...wordsA].filter((w) => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);
  return union.size === 0 ? 0 : intersection.size / union.size;
}
