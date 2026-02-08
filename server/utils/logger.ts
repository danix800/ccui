/**
 * Centralized logging utility with timestamp support
 * Maintains backward compatibility with existing logging patterns
 */

// Type definitions
interface Colors {
  reset: string;
  bright: string;
  cyan: string;
  green: string;
  yellow: string;
  blue: string;
  red: string;
  dim: string;
}

interface ColorFunctions {
  info: (text: string) => string;
  ok: (text: string) => string;
  warn: (text: string) => string;
  error: (text: string) => string;
  tip: (text: string) => string;
  bright: (text: string) => string;
  dim: (text: string) => string;
}

interface Logger {
  log: (message: string) => void;
  error: (message: string) => void;
  warn: (message: string) => void;
  debug: (message: string) => void;
  info: (message: string) => void;
  ok: (message: string) => void;
  warning: (message: string) => void;
  err: (message: string) => void;
  tip: (message: string) => void;
  colored: (coloredText: string) => void;
  colors: ColorFunctions;
  timestamp: () => string;
}

interface OriginalConsole {
  log: (...args: any[]) => void;
  error: (...args: any[]) => void;
  warn: (...args: any[]) => void;
}

const colors: Colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    cyan: '\x1b[36m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    red: '\x1b[31m',
    dim: '\x1b[2m',
};

/**
 * Get current timestamp in ISO 8601 format
 * @returns Timestamp like [2026-02-04T12:34:56.789Z]
 */
function getTimestamp(): string {
    return `[${new Date().toISOString()}]`;
}

// Store original console methods BEFORE monkey patching
const originalLog = console.log;
const originalError = console.error;
const originalWarn = console.warn;

/**
 * Core logging function that adds timestamp to any message
 * Uses ORIGINAL console methods to avoid double timestamps
 * @param message - The log message
 * @param logFn - The original console method to use
 */
function logWithTimestamp(message: string, logFn: (...args: any[]) => void = originalLog): void {
    const timestamp = getTimestamp();
    logFn(`${timestamp} ${message}`);
}

/**
 * Color utility functions
 */
const c: ColorFunctions = {
    info: (text: string): string => `${colors.cyan}${text}${colors.reset}`,
    ok: (text: string): string => `${colors.green}${text}${colors.reset}`,
    warn: (text: string): string => `${colors.yellow}${text}${colors.reset}`,
    error: (text: string): string => `${colors.red}${text}${colors.reset}`,
    tip: (text: string): string => `${colors.blue}${text}${colors.reset}`,
    bright: (text: string): string => `${colors.bright}${text}${colors.reset}`,
    dim: (text: string): string => `${colors.dim}${text}${colors.reset}`,
};

/**
 * Logger object with timestamp-enabled methods
 * Uses original console methods to avoid double timestamps
 */
const logger: Logger = {
    // Raw logging with timestamp
    log: (message: string): void => logWithTimestamp(message, originalLog),
    error: (message: string): void => logWithTimestamp(message, originalError),
    warn: (message: string): void => logWithTimestamp(message, originalWarn),

    // Level-specific logging with colors and timestamps
    debug: (message: string): void => logWithTimestamp(`${c.dim('[DEBUG]')} ${message}`, originalLog),
    info: (message: string): void => logWithTimestamp(`${c.info('[INFO]')} ${message}`, originalLog),
    ok: (message: string): void => logWithTimestamp(`${c.ok('[OK]')} ${message}`, originalLog),
    warning: (message: string): void => logWithTimestamp(`${c.warn('[WARN]')} ${message}`, originalWarn),
    err: (message: string): void => logWithTimestamp(`${c.error('[ERROR]')} ${message}`, originalError),
    tip: (message: string): void => logWithTimestamp(`${c.tip('[TIP]')} ${message}`, originalLog),

    // Convenience method for colored messages without level prefix
    colored: (coloredText: string): void => logWithTimestamp(coloredText, originalLog),

    // Access to color functions for manual formatting
    colors: c,

    // Direct access to timestamp function for custom formatting
    timestamp: getTimestamp,
};

/**
 * Backward compatibility: Monkey patch console methods to add timestamps
 * This ensures existing console.log/error/warn calls automatically get timestamps
 */
console.log = function(...args: any[]): void {
    const timestamp = getTimestamp();
    originalLog(timestamp, ...args);
};

console.error = function(...args: any[]): void {
    const timestamp = getTimestamp();
    originalError(timestamp, ...args);
};

console.warn = function(...args: any[]): void {
    const timestamp = getTimestamp();
    originalWarn(timestamp, ...args);
};

export {
    logger,
    c,
    getTimestamp,
};

// For files that want to opt out of monkey patching
export const originalConsole: OriginalConsole = {
    log: originalLog,
    error: originalError,
    warn: originalWarn,
};

// Also export as default for convenience
export default logger;