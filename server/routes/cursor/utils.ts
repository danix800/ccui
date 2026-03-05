import crypto from 'crypto';
import os from 'os';
import path from 'path';

/**
 * Calculate MD5 hash for project path (used by Cursor for session identification)
 */
export function calculateCwdId(projectPath?: string): string {
  return crypto
    .createHash('md5')
    .update(projectPath || process.cwd())
    .digest('hex');
}

/**
 * Get Cursor chats directory for a given project path
 */
export function getCursorChatsPath(projectPath?: string): string {
  const cwdId = calculateCwdId(projectPath);
  return path.join(os.homedir(), '.cursor', 'chats', cwdId);
}

/**
 * Get Cursor config directory path
 */
export function getCursorConfigDir(): string {
  return path.join(os.homedir(), '.cursor');
}

/**
 * Get Cursor CLI config file path
 */
export function getCursorConfigPath(): string {
  return path.join(getCursorConfigDir(), 'cli-config.json');
}

/**
 * Get Cursor MCP config file path
 */
export function getCursorMcpPath(): string {
  return path.join(getCursorConfigDir(), 'mcp.json');
}

/**
 * Parse hex-encoded JSON from Cursor SQLite values
 */
function safeToString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Buffer) return value.toString();
  try {
    if (typeof value === 'object' && value !== null) {
      const maybeToString = (value as { toString?: unknown }).toString;
      if (typeof maybeToString === 'function') {
        return (value as { toString: () => string }).toString();
      }
    }
  } catch {
    // ignore
  }
  return String(value);
}

export function parseHexJson(value: unknown): unknown {
  try {
    const s = safeToString(value);
    const hexMatch = s.match(/^[0-9a-fA-F]+$/);
    if (hexMatch) {
      const jsonStr = Buffer.from(s, 'hex').toString('utf8');
      const parsed: unknown = JSON.parse(jsonStr);
      return parsed;
    }
    return s;
  } catch (_e) {
    return safeToString(value);
  }
}

/**
 * Normalize timestamp to ISO string (handles various Cursor timestamp formats)
 */
export function normalizeTimestamp(timestamp: number | string | null | undefined): string | null {
  if (typeof timestamp === 'number') {
    if (timestamp < 1e12) {
      timestamp = timestamp * 1000; // seconds -> ms
    }
    return new Date(timestamp).toISOString();
  } else if (typeof timestamp === 'string') {
    const n = Number(timestamp);
    if (!Number.isNaN(n)) {
      const ms = n < 1e12 ? n * 1000 : n;
      return new Date(ms).toISOString();
    } else {
      // Assume it's already an ISO/date string
      const d = new Date(timestamp);
      return isNaN(d.getTime()) ? null : d.toISOString();
    }
  }
  return null;
}
