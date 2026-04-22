/**
 * Session Knowledge Extractor
 *
 * Extracts `<session_knowledge>` blocks from assistant responses, parses
 * structured entries, and auto-saves them to the knowledge store with
 * session scope. Returns stripped text for frontend display.
 *
 * Entry format (one per line, pipe-delimited):
 *   category|title|content|tag1,tag2
 */

import knowledgeRepo from '@server/repositories/knowledge';
import { createLogger } from '@server/utils/logger';
import { resolveProjectId } from '@server/utils/project-identity';

import type { KnowledgeCategory } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

// Require opening tag at start of a line (with optional whitespace) to avoid
// matching inline references like `<session_knowledge>` in markdown text.
const SESSION_KNOWLEDGE_RE = /^\s*<session_knowledge>\n([\s\S]*?)\n\s*<\/session_knowledge>/gm;

const VALID_CATEGORIES = new Set<string>(['pattern', 'decision', 'gotcha', 'preference', 'fact']);

interface ParsedEntry {
  category: KnowledgeCategory;
  title: string;
  content: string;
  tags: string[];
}

/**
 * Parse a single `<session_knowledge>` block into structured entries.
 * Each non-empty line is expected to be: category|title|content|tags
 * Lines that fail parsing are skipped with a warning.
 */
function parseSessionKnowledgeBlock(block: string): ParsedEntry[] {
  const entries: ParsedEntry[] = [];

  for (const rawLine of block.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line.split('|');
    if (parts.length < 3) {
      log.warn(
        'Session knowledge: skipping malformed line (need at least category|title|content)',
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
        line: line.slice(0, 120),
      });
      continue;
    }

    const title = parts[1].trim();
    const content = parts[2].trim();
    const tags =
      parts.length >= 4
        ? parts[3]
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [];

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
 * Extract `<session_knowledge>` blocks from assistant text, save entries
 * to the knowledge store, and return the text with blocks stripped.
 *
 * This is best-effort: parsing/save failures are logged but never throw.
 */
export function extractAndSaveSessionKnowledge(
  text: string,
  appSessionId: string,
  projectPath?: string
): { strippedText: string; savedCount: number } {
  let savedCount = 0;

  // Collect all blocks
  const allEntries: ParsedEntry[] = [];
  for (const match of text.matchAll(SESSION_KNOWLEDGE_RE)) {
    const blockContent = match[1];
    const parsed = parseSessionKnowledgeBlock(blockContent);
    allEntries.push(...parsed);
  }

  if (allEntries.length === 0) {
    // Strip tags even if no valid entries parsed (agent may have output empty block)
    const strippedText = text.replace(SESSION_KNOWLEDGE_RE, '').trimEnd();
    return { strippedText, savedCount: 0 };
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
  for (const entry of allEntries) {
    try {
      knowledgeRepo.save(entry.content, entry.category, {
        title: entry.title,
        scope: `session:${appSessionId}`,
        projectId: projectId ?? null,
        tags: entry.tags,
        confidence: 0.7,
        sourceType: 'session',
        sourceId: appSessionId,
      });
      savedCount++;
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

  // Strip blocks from text
  const strippedText = text.replace(SESSION_KNOWLEDGE_RE, '').trimEnd();
  return { strippedText, savedCount };
}
