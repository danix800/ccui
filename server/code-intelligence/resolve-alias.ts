import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface PathAlias {
  /** The prefix pattern without the wildcard (e.g. "@server/") */
  prefix: string;
  /** The target directory relative to project root (e.g. "server/") */
  target: string;
}

/**
 * Parse tsconfig.json `compilerOptions.paths` into a list of PathAlias entries.
 * Only handles the simple `"@prefix/*": ["dir/*"]` pattern.
 */
export function parseTsconfigPaths(projectPath: string): PathAlias[] {
  const tsconfigPath = path.join(projectPath, 'tsconfig.json');
  let content: string;
  try {
    content = fs.readFileSync(tsconfigPath, 'utf-8');
  } catch {
    return [];
  }

  try {
    // Strip comments while preserving string literals (naive regex breaks on glob paths like "@/*")
    const stripped = content.replace(/"(?:[^"\\]|\\.)*"|\/\/.*$|\/\*[\s\S]*?\*\//gm, (match) =>
      match.startsWith('"') ? match : ''
    );
    const config = JSON.parse(stripped) as {
      compilerOptions?: { paths?: Record<string, string[]>; baseUrl?: string };
    };

    const paths = config.compilerOptions?.paths;
    if (!paths) return [];

    const baseUrl = config.compilerOptions?.baseUrl ?? '.';
    const aliases: PathAlias[] = [];

    for (const [pattern, targets] of Object.entries(paths)) {
      // We only handle "@alias/*" → ["dir/*"] patterns
      if (!pattern.endsWith('/*') || !targets[0]?.endsWith('/*')) continue;

      const prefix = pattern.slice(0, -1); // "@server/*" → "@server/"
      const rawTarget = targets[0].slice(0, -1); // "server/*" → "server/"
      const target = path.normalize(path.join(baseUrl, rawTarget));

      aliases.push({ prefix, target });
    }

    if (aliases.length > 0) {
      log.debug('Loaded tsconfig path aliases', {
        projectPath,
        aliases: aliases.map((a) => `${a.prefix} → ${a.target}`),
      });
    }

    return aliases;
  } catch (err) {
    log.warn('Failed to parse tsconfig.json paths', { projectPath, err });
    return [];
  }
}

/**
 * Try to resolve a non-relative import using tsconfig path aliases.
 * Returns the project-relative path (without extension) or null if no alias matches.
 */
export function resolveAliasImport(source: string, aliases: PathAlias[]): string | null {
  for (const alias of aliases) {
    if (source.startsWith(alias.prefix)) {
      const rest = source.slice(alias.prefix.length);
      return path.normalize(path.join(alias.target, rest));
    }
  }
  return null;
}

/**
 * Get both candidate paths for a Python absolute import:
 * 1. Sibling (relative to the importing file's directory)
 * 2. Root-level (from project root)
 */
export function getPythonImportCandidates(source: string, fromFileDir: string): string[] {
  const asPath = source.replace(/\./g, '/');
  const candidates: string[] = [];

  // Sibling resolution (same directory)
  const siblingPath = path.normalize(path.join(fromFileDir, asPath));
  candidates.push(siblingPath);

  // Root-level resolution
  const rootPath = path.normalize(asPath);
  if (rootPath !== siblingPath) {
    candidates.push(rootPath);
  }

  return candidates;
}
