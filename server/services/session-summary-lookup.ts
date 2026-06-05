import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createLogger } from '@server/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

const log = createLogger(import.meta.url);

const FALLBACK_MAX_LEN = 80;

interface JsonlEntry {
  type?: string;
  summary?: string;
  message?: {
    role?: string;
    content?: string | Array<{ type?: string; text?: string }>;
  };
}

function extractUserText(entry: JsonlEntry): string | null {
  if (entry.type !== 'user' || !entry.message || entry.message.role !== 'user') return null;
  const c = entry.message.content;
  if (typeof c === 'string') return c.trim() || null;
  if (Array.isArray(c)) {
    for (const part of c) {
      if (part?.type === 'text' && typeof part.text === 'string') {
        const t = part.text.trim();
        if (t) return t;
      }
    }
  }
  return null;
}

/**
 * Look up the human-readable summary for a single session by reading its JSONL
 * file directly. Returns null if the file doesn't exist or has no derivable
 * summary. Does NOT throw on I/O errors — returns null and logs at debug.
 */
export async function getSessionSummaryById(
  projectPath: string,
  sessionId: string
): Promise<string | null> {
  const projectName = pathToProjectName(projectPath);
  const file = path.join(os.homedir(), '.claude', 'projects', projectName, `${sessionId}.jsonl`);

  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    log.debug('session jsonl not readable', { file, err: (err as Error).message });
    return null;
  }

  const lines = raw.split('\n').filter((l) => l.trim().length > 0);
  let latestSummary: string | null = null;
  let firstUserText: string | null = null;

  for (const line of lines) {
    let entry: JsonlEntry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type === 'summary' && typeof entry.summary === 'string' && entry.summary.trim()) {
      latestSummary = entry.summary.trim();
    } else if (!firstUserText) {
      const text = extractUserText(entry);
      if (text) firstUserText = text;
    }
  }

  if (latestSummary) return latestSummary;
  if (firstUserText) {
    return firstUserText.length > FALLBACK_MAX_LEN
      ? firstUserText.slice(0, FALLBACK_MAX_LEN) + '…'
      : firstUserText;
  }
  return null;
}
