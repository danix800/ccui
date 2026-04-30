import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ParsedLogEntry {
  timestamp: string;
  level: string;
  module: string;
  message: string;
  context: string;
}

// Log line format: [2026-01-01T12:00:00.000Z] [INFO ] [module-name] message key=value ...
// Note: server.log contains ANSI color codes (e.g. \x1b[36m), so we strip them before matching.
const LOG_LINE_RE = /^\[(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\]\s+\[(\w+)\s*\]\s+\[([^\]]+)\]\s+(.+)$/;

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

function stripAnsi(str: string): string {
  return str.replace(ANSI_RE, '');
}

/**
 * Parse a timeRange string like '1h', '24h', '7d' into milliseconds.
 * Returns null if the format is unrecognized.
 */
function parseTimeRange(timeRange: string): number | null {
  const match = timeRange.match(/^(\d+)([smhd])$/);
  if (!match) return null;
  const value = parseInt(match[1], 10);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return value * (multipliers[unit] ?? 0);
}

/**
 * Extract directive filters from a query string.
 * Supported directives: level:error, module:harness-db
 * Returns the remaining query text after stripping directives.
 */
function extractDirectives(query: string): {
  levelFilter: string | null;
  moduleFilter: string | null;
  textQuery: string;
} {
  let levelFilter: string | null = null;
  let moduleFilter: string | null = null;
  let remaining = query;

  const levelMatch = remaining.match(/(?:^|\s)level:(\S+)/i);
  if (levelMatch) {
    levelFilter = levelMatch[1].toUpperCase();
    remaining = remaining.replace(levelMatch[0], ' ').trim();
  }

  const moduleMatch = remaining.match(/(?:^|\s)module:(\S+)/i);
  if (moduleMatch) {
    moduleFilter = moduleMatch[1];
    remaining = remaining.replace(moduleMatch[0], ' ').trim();
  }

  return { levelFilter, moduleFilter, textQuery: remaining.trim() };
}

/**
 * Resolve the path to the CCUI .claude-code-ui/server.log file.
 * Reads .claude-code-ui/dev-server.json for the project root if available,
 * otherwise falls back to the current working directory.
 */
function resolveLogFilePath(): string {
  try {
    const devServerJson = path.join(process.cwd(), '.claude-code-ui', 'dev-server.json');
    if (fs.existsSync(devServerJson)) {
      const raw = fs.readFileSync(devServerJson, 'utf-8');
      const parsed = JSON.parse(raw) as { server?: { worktree?: string } };
      // .claude-code-ui/dev-server.json doesn't record the project root explicitly —
      // but the file itself lives in the project root, so we use process.cwd().
      log.debug('resolved log file via .claude-code-ui/dev-server.json', {
        cwd: process.cwd(),
        parsed,
      });
    }
  } catch {
    // Ignore — fall back to cwd
  }
  return path.join(process.cwd(), '.claude-code-ui', 'server.log');
}

/**
 * ServerLogAdapter queries CCUI's own .claude-code-ui/server.log file.
 *
 * Supports:
 * - timeRange filtering ('1h', '24h', '7d', etc.)
 * - text search (includes matching or regex)
 * - level: directive (e.g. level:error)
 * - module: directive (e.g. module:harness-db)
 */
export class ServerLogAdapter {
  query(options: { query: string; timeRange?: string }): ParsedLogEntry[] {
    const logFilePath = resolveLogFilePath();

    if (!fs.existsSync(logFilePath)) {
      log.info('.claude-code-ui/server.log not found, returning empty result', { logFilePath });
      return [];
    }

    const { levelFilter, moduleFilter, textQuery } = extractDirectives(options.query);

    // Build time window
    let cutoffMs: number | null = null;
    if (options.timeRange) {
      const rangeMs = parseTimeRange(options.timeRange);
      if (rangeMs !== null) {
        cutoffMs = Date.now() - rangeMs;
      }
    }

    log.debug('server-log-adapter query', {
      logFilePath,
      levelFilter,
      moduleFilter,
      textQuery,
      cutoffMs,
    });

    const content = fs.readFileSync(logFilePath, 'utf-8');
    const lines = content.split('\n');
    const results: ParsedLogEntry[] = [];

    for (const line of lines) {
      if (!line.trim()) continue;

      const match = LOG_LINE_RE.exec(stripAnsi(line));
      if (!match) continue;

      const [, timestamp, level, module, rest] = match;

      // Time range filter
      if (cutoffMs !== null) {
        const entryMs = new Date(timestamp).getTime();
        if (isNaN(entryMs) || entryMs < cutoffMs) continue;
      }

      // Level filter
      if (levelFilter && level.toUpperCase() !== levelFilter) continue;

      // Module filter
      if (moduleFilter && !module.includes(moduleFilter)) continue;

      // Text search
      if (textQuery) {
        let matched = false;
        try {
          const re = new RegExp(textQuery, 'i');
          matched = re.test(rest) || re.test(module);
        } catch {
          // Invalid regex — fall back to plain includes
          matched = rest.toLowerCase().includes(textQuery.toLowerCase());
        }
        if (!matched) continue;
      }

      // Split message from trailing key=value context (best-effort)
      const contextIndex = rest.search(/\s+\w+=\S/);
      const message = contextIndex >= 0 ? rest.slice(0, contextIndex).trim() : rest.trim();
      const context = contextIndex >= 0 ? rest.slice(contextIndex).trim() : '';

      results.push({ timestamp, level: level.trim(), module, message, context });
    }

    log.info('server-log-adapter results', { count: results.length });
    return results;
  }
}

export const serverLogAdapter = new ServerLogAdapter();
