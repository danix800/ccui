/**
 * Normalization & display helpers for CompletionPayload.outputs entries.
 *
 * Generators historically submitted strings, but newer ones (e.g. the
 * muleteam-orval Generator session app-99196fe4-…) emit structured
 * file→commit(s) mappings inside the same array:
 *
 *   [
 *     "raw string still allowed",
 *     { file: "path/to/x.ts", commit: "abc1234" },
 *     { file: "path/to/y.ts", commits: ["abc1234", "def5678"] },
 *   ]
 *
 * Without normalization the React UI rendered the objects directly via
 * <li>{o}</li> and crashed with React error #31 ("Objects are not valid as a
 * React child"). These helpers give both server-side normalization and a
 * deterministic display formatter so the data is preserved and shown safely.
 */
import type { OutputFileRef, OutputItem } from '../types/harness';

/** Number of SHA characters to keep when rendering a commit reference. */
const SHA_DISPLAY_LEN = 7;
/** Show up to this many commits before collapsing the remainder into "+N more". */
const MAX_COMMITS_DISPLAYED = 3;

export function isOutputFileRef(value: unknown): value is OutputFileRef {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.file !== 'string' || candidate.file.length === 0) return false;
  if (candidate.commit !== undefined && typeof candidate.commit !== 'string') return false;
  if (candidate.commits !== undefined) {
    if (!Array.isArray(candidate.commits)) return false;
    if (!candidate.commits.every((s) => typeof s === 'string')) return false;
  }
  return true;
}

/**
 * Coerce a raw value into a renderable OutputItem.
 * - strings pass through
 * - objects with a string `file` are kept (extra fields dropped)
 * - anything else is JSON-stringified so the UI can still render the value
 */
export function coerceOutputItem(raw: unknown): OutputItem {
  if (typeof raw === 'string') return raw;
  if (isOutputFileRef(raw)) {
    const ref: OutputFileRef = { file: raw.file };
    if (typeof raw.commit === 'string') ref.commit = raw.commit;
    if (Array.isArray(raw.commits)) ref.commits = raw.commits.slice();
    return ref;
  }
  try {
    return JSON.stringify(raw);
  } catch {
    return String(raw);
  }
}

export function normalizeOutputs(raw: unknown): OutputItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(coerceOutputItem);
}

/**
 * KnownIssues used to be typed as string[]. To avoid the same React #31
 * trap we coerce non-string entries into strings on ingest.
 */
export function normalizeKnownIssues(raw: unknown): string[] {
  if (typeof raw === 'string') return [raw];
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    if (typeof entry === 'string') return entry;
    try {
      return JSON.stringify(entry);
    } catch {
      return String(entry);
    }
  });
}

function shortenSha(sha: string): string {
  return sha.length > SHA_DISPLAY_LEN ? sha.slice(0, SHA_DISPLAY_LEN) : sha;
}

/**
 * Render an OutputItem as a single-line string suitable for a <li>.
 * Pure (no React imports) so it can be reused server-side or in tests.
 */
export function formatOutputItem(item: OutputItem): string {
  if (typeof item === 'string') return item;

  const shas: string[] = [];
  if (item.commit) shas.push(item.commit);
  if (item.commits) shas.push(...item.commits);

  if (shas.length === 0) return item.file;

  const head = shas.slice(0, MAX_COMMITS_DISPLAYED).map(shortenSha).join(', ');
  const rest = shas.length - MAX_COMMITS_DISPLAYED;
  const suffix = rest > 0 ? `${head} (+${rest} more)` : head;
  return `${item.file} · ${suffix}`;
}
