/**
 * Centralized logging utility with module-based filtering and structured output.
 *
 * Usage:
 *   import { createLogger } from '@server/utils/logger';
 *   const log = createLogger(import.meta.url);
 *   log.debug('cache hit', { key, age });
 *   log.info('server started', { port });
 *   log.warn('deprecated API called');
 *   log.error('failed to read', { err, filePath });
 */

import { basename, extname } from 'path';
import { fileURLToPath } from 'url';

// ─── Types ────────────────────────────────────────────────────────────────────

type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type Context = Record<string, unknown>;

interface ModuleLogger {
  debug(message: string, context?: Context): void;
  info(message: string, context?: Context): void;
  warn(message: string, context?: Context): void;
  error(message: string, context?: Context): void;
}

// ─── ANSI Colors ──────────────────────────────────────────────────────────────

const RESET = '\x1b[0m';
const DIM = '\x1b[2m';
const CYAN = '\x1b[36m';
const YELLOW = '\x1b[33m';
const RED = '\x1b[31m';
const BOLD = '\x1b[1m';

// ─── Level Config ─────────────────────────────────────────────────────────────

const LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

// Level display tags (padded to 5 chars for alignment)
const LEVEL_TAGS: Record<LogLevel, string> = {
  debug: `${DIM}[DEBUG]${RESET}`,
  info: `${CYAN}[INFO] ${RESET}`,
  warn: `${YELLOW}[WARN] ${RESET}`,
  error: `${BOLD}${RED}[ERROR]${RESET}`,
};

// ─── Runtime Configuration ────────────────────────────────────────────────────

/**
 * Resolve effective log level from LOG_LEVEL env var.
 * Default: debug in development, info in production.
 */
function resolveMinLevel(): number {
  const envLevel = process.env.LOG_LEVEL?.toLowerCase() as LogLevel | undefined;
  if (envLevel && envLevel in LEVELS) {
    return LEVELS[envLevel];
  }
  // Default: debug in dev, info in prod
  return process.env.NODE_ENV === 'production' ? LEVELS.info : LEVELS.debug;
}

/**
 * Parse LOG_MODULES glob patterns into a matcher function.
 * Supports '*' wildcard. E.g. "ws-*,entry-cache"
 */
function resolveModuleFilter(): ((module: string) => boolean) | null {
  const raw = process.env.LOG_MODULES;
  if (!raw) return null;

  const patterns = raw.split(',').map((p) => p.trim().toLowerCase());

  return (module: string): boolean => {
    const mod = module.toLowerCase();
    return patterns.some((pattern) => {
      if (pattern === '*') return true;
      if (pattern.endsWith('*')) {
        return mod.startsWith(pattern.slice(0, -1));
      }
      if (pattern.startsWith('*')) {
        return mod.endsWith(pattern.slice(1));
      }
      return mod === pattern;
    });
  };
}

// Resolved once at module load — hot enough to not need lazy evaluation
let minLevel = resolveMinLevel();
let moduleFilter = resolveModuleFilter();

/**
 * Re-read env vars (for testing or dynamic reconfiguration).
 * Not typically needed in production.
 */
export function reconfigureLogger(): void {
  minLevel = resolveMinLevel();
  moduleFilter = resolveModuleFilter();
}

// ─── Core Helpers ─────────────────────────────────────────────────────────────

/**
 * Derive a short module name from import.meta.url.
 * "file:///...server/services/message-service.ts" → "message-service"
 */
function deriveModuleName(importMetaUrl: string): string {
  try {
    const filePath = fileURLToPath(importMetaUrl);
    const filename = basename(filePath, extname(filePath));
    return filename;
  } catch {
    // Fallback if parsing fails
    return importMetaUrl;
  }
}

/**
 * Format context object as "key=value" pairs appended to message.
 */
function formatContext(context?: Context): string {
  if (!context || Object.keys(context).length === 0) return '';
  return (
    ' ' +
    Object.entries(context)
      .map(([k, v]) => {
        if (v instanceof Error) {
          return `${k}=${v.message}`;
        }
        if (typeof v === 'object' && v !== null) {
          return `${k}=${JSON.stringify(v)}`;
        }
        return `${k}=${String(v)}`;
      })
      .join(' ')
  );
}

// Store original console methods before any monkey-patching
// eslint-disable-next-line no-console
const _origLog = console.log;
// eslint-disable-next-line no-console
const _origWarn = console.warn;
// eslint-disable-next-line no-console
const _origError = console.error;

function emit(level: LogLevel, module: string, message: string, context?: Context): void {
  if (LEVELS[level] < minLevel) return;
  if (moduleFilter && !moduleFilter(module)) return;

  const timestamp = new Date().toISOString();
  const tag = LEVEL_TAGS[level];
  const ctx = formatContext(context);
  const line = `[${timestamp}] ${tag} [${module}] ${message}${ctx}`;

  if (level === 'error') {
    _origError(line);
  } else if (level === 'warn') {
    _origWarn(line);
  } else {
    _origLog(line);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Create a logger bound to a specific module.
 *
 * Backend usage (auto-derive module name from file path):
 *   const log = createLogger(import.meta.url);
 *
 * @param importMetaUrl - Pass `import.meta.url` to auto-derive the module name.
 */
export function createLogger(importMetaUrl: string): ModuleLogger {
  const module = deriveModuleName(importMetaUrl);
  return {
    debug: (message: string, context?: Context) => emit('debug', module, message, context),
    info: (message: string, context?: Context) => emit('info', module, message, context),
    warn: (message: string, context?: Context) => emit('warn', module, message, context),
    error: (message: string, context?: Context) => emit('error', module, message, context),
  };
}

// ─── Legacy Exports (backward compatibility) ──────────────────────────────────

/**
 * For files that need access to original console before monkey-patching.
 * @deprecated Prefer createLogger(import.meta.url) instead.
 */
export const originalConsole = {
  log: _origLog,
  error: _origError,
  warn: _origWarn,
};

/**
 * @deprecated Use createLogger(import.meta.url) instead.
 */
export function getTimestamp(): string {
  return `[${new Date().toISOString()}]`;
}
