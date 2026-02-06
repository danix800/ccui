import crypto from 'crypto';
import path from 'path';
import os from 'os';

/**
 * Calculate MD5 hash for project path (used by Cursor for session identification)
 */
export function calculateCwdId(projectPath) {
  return crypto.createHash('md5').update(projectPath || process.cwd()).digest('hex');
}

/**
 * Get Cursor chats directory for a given project path
 */
export function getCursorChatsPath(projectPath) {
  const cwdId = calculateCwdId(projectPath);
  return path.join(os.homedir(), '.cursor', 'chats', cwdId);
}

/**
 * Get Cursor config directory path
 */
export function getCursorConfigDir() {
  return path.join(os.homedir(), '.cursor');
}

/**
 * Get Cursor CLI config file path
 */
export function getCursorConfigPath() {
  return path.join(getCursorConfigDir(), 'cli-config.json');
}

/**
 * Get Cursor MCP config file path
 */
export function getCursorMcpPath() {
  return path.join(getCursorConfigDir(), 'mcp.json');
}

/**
 * Parse hex-encoded JSON from Cursor SQLite values
 */
export function parseHexJson(value) {
  try {
    const hexMatch = value.toString().match(/^[0-9a-fA-F]+$/);
    if (hexMatch) {
      const jsonStr = Buffer.from(value, 'hex').toString('utf8');
      return JSON.parse(jsonStr);
    }
    return value.toString();
  } catch (e) {
    return value.toString();
  }
}

/**
 * Normalize timestamp to ISO string (handles various Cursor timestamp formats)
 */
export function normalizeTimestamp(timestamp) {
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