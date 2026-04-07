/**
 * Frontend logging utility with localStorage-based runtime filtering.
 *
 * Usage:
 *   import { createLogger } from '@/utils/logger';
 *   const log = createLogger('useSessionLoader');
 *   log.debug('external update', { counter });
 *   log.info('session loaded', { id });
 *   log.warn('stale session detected');
 *   log.error('failed to connect', { err });
 *
 * Runtime control (browser console):
 *   localStorage.setItem('ccui-log-level', 'debug');   // Show all
 *   localStorage.setItem('ccui-log-modules', 'useSessionLoader,ws-*');
 *   localStorage.removeItem('ccui-log-level');          // Restore default
 */

// ─── Types ────────────────────────────────────────────────────────────────────

type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type Context = Record<string, unknown>;

export interface ModuleLogger {
  debug(message: string, context?: Context): void;
  info(message: string, context?: Context): void;
  warn(message: string, context?: Context): void;
  error(message: string, context?: Context): void;
}

// ─── Level Config ─────────────────────────────────────────────────────────────

const LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

// Silent level (above all real levels)
const SILENT_LEVEL = 99;

// ─── Runtime Configuration ────────────────────────────────────────────────────

function resolveMinLevel(): number {
  try {
    const stored = localStorage.getItem('ccui-log-level')?.toLowerCase() as LogLevel | null;
    if (stored && stored in LEVELS) {
      return LEVELS[stored];
    }
  } catch {
    // localStorage unavailable (SSR, iframe sandbox, etc.)
  }

  // Default: debug in development, silent in production
  return import.meta.env.DEV ? LEVELS.debug : SILENT_LEVEL;
}

function resolveModuleFilter(): ((module: string) => boolean) | null {
  try {
    const raw = localStorage.getItem('ccui-log-modules');
    if (!raw) return null;

    const patterns = raw.split(',').map((p) => p.trim().toLowerCase());
    return (module: string): boolean => {
      const mod = module.toLowerCase();
      return patterns.some((pattern) => {
        if (pattern === '*') return true;
        if (pattern.endsWith('*')) return mod.startsWith(pattern.slice(0, -1));
        if (pattern.startsWith('*')) return mod.endsWith(pattern.slice(1));
        return mod === pattern;
      });
    };
  } catch {
    return null;
  }
}

// ─── Core Helpers ─────────────────────────────────────────────────────────────

function formatContext(context?: Context): string {
  if (!context || Object.keys(context).length === 0) return '';
  return (
    ' ' +
    Object.entries(context)
      .map(([k, v]) => {
        if (v instanceof Error) return `${k}=${v.message}`;
        if (typeof v === 'object' && v !== null) return `${k}=${JSON.stringify(v)}`;
        return `${k}=${String(v)}`;
      })
      .join(' ')
  );
}

function emit(level: LogLevel, module: string, message: string, context?: Context): void {
  // Re-read config on each emit so localStorage changes take effect immediately
  const minLevel = resolveMinLevel();
  const moduleFilter = resolveModuleFilter();

  if (LEVELS[level] < minLevel) return;
  if (moduleFilter && !moduleFilter(module)) return;

  const ctx = formatContext(context);
  const line = `[${level.toUpperCase()}] [${module}] ${message}${ctx}`;

  // Use browser's native log level methods so devtools can filter by level
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else if (level === 'info') {
    console.info(line);
  } else {
    console.debug(line);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Create a logger bound to a specific module.
 *
 * Frontend usage (pass module name manually):
 *   const log = createLogger('MyComponent');
 *   const log = createLogger('useMyHook');
 *
 * @param moduleName - Short descriptive name for the module (component or hook name).
 */
export function createLogger(moduleName: string): ModuleLogger {
  return {
    debug: (message: string, context?: Context) => emit('debug', moduleName, message, context),
    info: (message: string, context?: Context) => emit('info', moduleName, message, context),
    warn: (message: string, context?: Context) => emit('warn', moduleName, message, context),
    error: (message: string, context?: Context) => emit('error', moduleName, message, context),
  };
}
