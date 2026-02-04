/**
 * Centralized logging utility with timestamp support
 * Maintains backward compatibility with existing logging patterns
 */

const colors = {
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
 * @returns {string} Timestamp like [2026-02-04T12:34:56.789Z]
 */
function getTimestamp() {
    return `[${new Date().toISOString()}]`;
}

// Store original console methods BEFORE monkey patching
const originalLog = console.log;
const originalError = console.error;
const originalWarn = console.warn;

/**
 * Core logging function that adds timestamp to any message
 * Uses ORIGINAL console methods to avoid double timestamps
 * @param {string} message - The log message
 * @param {Function} logFn - The original console method to use
 */
function logWithTimestamp(message, logFn = originalLog) {
    const timestamp = getTimestamp();
    logFn(`${timestamp} ${message}`);
}

/**
 * Color utility functions
 */
const c = {
    info: (text) => `${colors.cyan}${text}${colors.reset}`,
    ok: (text) => `${colors.green}${text}${colors.reset}`,
    warn: (text) => `${colors.yellow}${text}${colors.reset}`,
    error: (text) => `${colors.red}${text}${colors.reset}`,
    tip: (text) => `${colors.blue}${text}${colors.reset}`,
    bright: (text) => `${colors.bright}${text}${colors.reset}`,
    dim: (text) => `${colors.dim}${text}${colors.reset}`,
};

/**
 * Logger object with timestamp-enabled methods
 * Uses original console methods to avoid double timestamps
 */
const logger = {
    // Raw logging with timestamp
    log: (message) => logWithTimestamp(message, originalLog),
    error: (message) => logWithTimestamp(message, originalError),
    warn: (message) => logWithTimestamp(message, originalWarn),

    // Level-specific logging with colors and timestamps
    debug: (message) => logWithTimestamp(`${c.dim('[DEBUG]')} ${message}`, originalLog),
    info: (message) => logWithTimestamp(`${c.info('[INFO]')} ${message}`, originalLog),
    ok: (message) => logWithTimestamp(`${c.ok('[OK]')} ${message}`, originalLog),
    warning: (message) => logWithTimestamp(`${c.warn('[WARN]')} ${message}`, originalWarn),
    err: (message) => logWithTimestamp(`${c.error('[ERROR]')} ${message}`, originalError),
    tip: (message) => logWithTimestamp(`${c.tip('[TIP]')} ${message}`, originalLog),

    // Convenience method for colored messages without level prefix
    colored: (coloredText) => logWithTimestamp(coloredText, originalLog),

    // Access to color functions for manual formatting
    colors: c,

    // Direct access to timestamp function for custom formatting
    timestamp: getTimestamp,
};

/**
 * Backward compatibility: Monkey patch console methods to add timestamps
 * This ensures existing console.log/error/warn calls automatically get timestamps
 */
console.log = function(...args) {
    const timestamp = getTimestamp();
    originalLog(timestamp, ...args);
};

console.error = function(...args) {
    const timestamp = getTimestamp();
    originalError(timestamp, ...args);
};

console.warn = function(...args) {
    const timestamp = getTimestamp();
    originalWarn(timestamp, ...args);
};

export {
    logger,
    c,
    getTimestamp,
};

// For files that want to opt out of monkey patching
export const originalConsole = {
    log: originalLog,
    error: originalError,
    warn: originalWarn,
};

// Also export as default for convenience
export default logger;