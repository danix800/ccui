import { execSync } from 'node:child_process';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface CacheEntry {
  value: string | null;
  expiresAt: number;
}

const TTL_MS = 10_000;
const cache = new Map<string, CacheEntry>();

/**
 * Returns the current git branch for the given absolute path, or null if the
 * path is not a git repo (or git is unavailable). Results are cached for
 * {@link TTL_MS} milliseconds so we don't fork `git` on every keystroke when
 * the session picker is open.
 */
export function getBranch(projectPath: string): string | null {
  const now = Date.now();
  const hit = cache.get(projectPath);
  if (hit && hit.expiresAt > now) return hit.value;

  let value: string | null = null;
  try {
    const out = execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 500,
    });
    value = out.toString().trim() || null;
  } catch (err) {
    log.debug('git branch lookup failed', { projectPath, err: (err as Error).message });
    value = null;
  }

  cache.set(projectPath, { value, expiresAt: now + TTL_MS });
  return value;
}

/** Test-only helper to wipe the in-memory cache between tests. */
export function _resetBranchCacheForTests(): void {
  cache.clear();
}
