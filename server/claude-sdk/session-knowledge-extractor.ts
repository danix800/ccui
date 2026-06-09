/**
 * Session Knowledge Extractor
 *
 * Extracts `<session_knowledge>` blocks from assistant responses, parses
 * structured entries, and auto-saves them to the knowledge store with
 * session scope. Returns stripped text for frontend display.
 *
 * Only the LAST `<session_knowledge>` block at the end of the text is
 * extracted — mid-text examples/discussions are ignored.
 *
 * Entry format (one per line, pipe-delimited):
 *   category|title|tag1,tag2|content
 * Content is always the LAST field so it can safely contain pipe characters.
 */

import knowledgeRepo from '@server/repositories/knowledge';
import { createLogger } from '@server/utils/logger';
import { resolveProjectId } from '@server/utils/project-identity';

import type { KnowledgeCategory } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

// Only match a <session_knowledge> block at the very end of the text (trailing
// whitespace allowed). The (?:^|\n) anchor ensures the tag starts either at the
// beginning of the text (when the block IS the entire message) or on its own line.
// The negative lookahead (?!\n<session_knowledge>\n) prevents matching across
// multiple structural blocks while still allowing entry content that mentions
// the tag name inline (e.g., "implements <session_knowledge> extraction").
// No global flag — we only want the single tail block.
const TAIL_SESSION_KNOWLEDGE_RE =
  /(?:^|\n)<session_knowledge>\n((?:(?!\n<session_knowledge>\n)[\s\S])*?)\n<\/session_knowledge>\s*$/;

// Matches empty or whitespace-only <session_knowledge> blocks at the end of
// text. Agents output these when they have nothing to save. These never contain
// parseable entries, so we only need to strip them — no extraction needed.
const EMPTY_SESSION_KNOWLEDGE_RE = /\n?<session_knowledge>\s*<\/session_knowledge>\s*$/;

const VALID_CATEGORIES = new Set<string>(['pattern', 'decision', 'gotcha', 'preference', 'fact']);

interface ParsedEntry {
  category: KnowledgeCategory;
  title: string;
  content: string;
  tags: string[];
}

/**
 * Parse a single `<session_knowledge>` block into structured entries.
 * Each non-empty line is expected to be: category|title|tags|content
 * Content is the last field and may contain pipe characters.
 * Lines that fail parsing are skipped with a warning.
 */
function parseSessionKnowledgeBlock(block: string): ParsedEntry[] {
  const entries: ParsedEntry[] = [];

  for (const rawLine of block.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line.split('|');
    if (parts.length < 4) {
      log.warn(
        'Session knowledge: skipping malformed line (need at least category|title|tags|content)',
        {
          line: line.slice(0, 120),
        }
      );
      continue;
    }

    const category = parts[0].trim().toLowerCase();
    if (!VALID_CATEGORIES.has(category)) {
      log.warn('Session knowledge: skipping line with invalid category', {
        category,
        partsLen: parts.length,
        line: line.slice(0, 120),
      });
      continue;
    }

    const title = parts[1].trim();
    const tags = parts[2]
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    // Content is everything from parts[3] onward, re-joined with '|'
    // so pipe characters in content are preserved.
    const content = parts.slice(3).join('|').trim();

    if (!content) {
      log.warn('Session knowledge: skipping line with empty content', { title });
      continue;
    }

    entries.push({
      category: category as KnowledgeCategory,
      title,
      content,
      tags,
    });
  }

  return entries;
}

/**
 * Strip `<session_knowledge>` blocks from text without saving.
 * Used by the message API replay path to ensure blocks are never shown
 * in the frontend, even when messages are re-read from JSONL.
 */
export function stripSessionKnowledgeBlocks(text: string): string {
  return text
    .replace(TAIL_SESSION_KNOWLEDGE_RE, '')
    .replace(EMPTY_SESSION_KNOWLEDGE_RE, '')
    .trimEnd();
}

/**
 * Extract the tail `<session_knowledge>` block from assistant text, save entries
 * to the knowledge store, and return the text with the block stripped.
 *
 * Only the last block at the end of the text is extracted — mid-text
 * examples and discussions of `<session_knowledge>` are left untouched.
 *
 * This is best-effort: parsing/save failures are logged but never throw.
 */
export function extractAndSaveSessionKnowledge(
  text: string,
  appSessionId: string,
  projectPath?: string
): { strippedText: string; savedCount: number; savedEntryIds: string[] } {
  const match = text.match(TAIL_SESSION_KNOWLEDGE_RE);

  if (!match) {
    // Still strip empty blocks even though there's nothing to extract
    const strippedText = text.replace(EMPTY_SESSION_KNOWLEDGE_RE, '').trimEnd();
    return { strippedText, savedCount: 0, savedEntryIds: [] };
  }

  const blockContent = match[1];
  const allEntries = parseSessionKnowledgeBlock(blockContent);

  // Strip the block from text regardless of parse results
  const strippedText = text.replace(TAIL_SESSION_KNOWLEDGE_RE, '').trimEnd();

  if (allEntries.length === 0) {
    return { strippedText, savedCount: 0, savedEntryIds: [] };
  }

  // Resolve project ID for tagging
  let projectId: string | undefined;
  if (projectPath) {
    try {
      projectId = resolveProjectId(projectPath);
    } catch {
      // Non-critical — save without project ID
    }
  }

  // Save each entry
  let savedCount = 0;
  const savedEntryIds: string[] = [];
  for (const entry of allEntries) {
    try {
      const result = knowledgeRepo.save(entry.content, entry.category, {
        title: entry.title,
        scope: `session:${appSessionId}`,
        projectId: projectId ?? null,
        tags: entry.tags,
        confidence: 0.7,
        sourceType: 'session',
        sourceId: appSessionId,
      });
      savedCount++;
      savedEntryIds.push(result.entry.id);
    } catch (err) {
      log.warn('Session knowledge: failed to save entry', {
        title: entry.title,
        err,
      });
    }
  }

  if (savedCount > 0) {
    log.info('Session knowledge: extracted and saved entries from assistant response', {
      sessionId: appSessionId.slice(0, 16),
      savedCount,
      totalParsed: allEntries.length,
    });
  }

  return { strippedText, savedCount, savedEntryIds };
}
