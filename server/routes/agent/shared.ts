import { userDb, apiKeysDb } from '@server/database/db';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, NextFunction } from 'express';

const log = createLogger(import.meta.url);

// Types for Express requests with user context
interface AuthenticatedRequest extends Request {
  user: {
    id: number;
    username: string;
  };
}

// Types for validation result
interface ValidationResult {
  valid: boolean;
  error?: string;
}

// Types for GitHub URL parsing result
interface GitHubUrlParts {
  owner: string;
  repo: string;
}

function containsAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Middleware to authenticate agent API requests.
 *
 * Supports two authentication modes:
 * 1. Platform mode (VITE_IS_PLATFORM=true): For managed/hosted deployments where
 *    authentication is handled by an external proxy. Requests are trusted and
 *    the default user context is used.
 *
 * 2. API key mode (default): For self-hosted deployments where users authenticate
 *    via API keys created in the UI. Keys are validated against the local database.
 */
export const validateExternalApiKey = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void => {
  // Platform mode: Authentication is handled externally (e.g., by a proxy layer).
  // Trust the request and use the default user context.
  if (process.env.VITE_IS_PLATFORM === 'true') {
    try {
      const user = userDb.getFirstUser();
      if (!user) {
        res.status(500).json({ error: 'Platform mode: No user found in database' });
        return;
      }
      req.user = user;
      next();
      return;
    } catch (error) {
      log.error('Platform mode error:', { err: error });
      res.status(500).json({ error: 'Platform mode: Failed to fetch user' });
      return;
    }
  }

  // Self-hosted mode: Validate API key from header or query parameter
  const apiKey = req.headers['x-api-key'] || req.query.apiKey;

  if (!apiKey || typeof apiKey !== 'string') {
    res.status(401).json({ error: 'API key required' });
    return;
  }

  const user = apiKeysDb.validateApiKey(apiKey);

  if (!user) {
    res.status(401).json({ error: 'Invalid or inactive API key' });
    return;
  }

  req.user = user;
  next();
};

/**
 * Auto-generate a branch name from a message
 * @param message - The agent message
 * @returns Generated branch name
 */
export function autogenerateBranchName(message: string): string {
  // Convert to lowercase, replace spaces/special chars with hyphens
  let branchName = message
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '') // Remove special characters
    .replace(/\s+/g, '-') // Replace spaces with hyphens
    .replace(/-+/g, '-') // Replace multiple hyphens with single
    .replace(/^-|-$/g, ''); // Remove leading/trailing hyphens

  // Ensure non-empty fallback
  if (!branchName) {
    branchName = 'task';
  }

  // Generate timestamp suffix (last 6 chars of base36 timestamp)
  const timestamp = Date.now().toString(36).slice(-6);
  const suffix = `-${timestamp}`;

  // Limit length to ensure total length including suffix fits within 50 characters
  const maxBaseLength = 50 - suffix.length;
  if (branchName.length > maxBaseLength) {
    branchName = branchName.substring(0, maxBaseLength);
  }

  // Remove any trailing hyphen after truncation and ensure no leading hyphen
  branchName = branchName.replace(/-$/, '').replace(/^-+/, '');

  // If still empty or starts with hyphen after cleanup, use fallback
  if (!branchName || branchName.startsWith('-')) {
    branchName = 'task';
  }

  // Combine base name with timestamp suffix
  branchName = `${branchName}${suffix}`;

  // Final validation: ensure it matches safe pattern
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(branchName)) {
    // Fallback to deterministic safe name
    return `branch-${timestamp}`;
  }

  return branchName;
}

/**
 * Validate a Git branch name
 * @param branchName - Branch name to validate
 * @returns Validation result
 */
export function validateBranchName(branchName: string): ValidationResult {
  if (!branchName || branchName.trim() === '') {
    return { valid: false, error: 'Branch name cannot be empty' };
  }

  // Git branch name rules
  const invalidPatterns = [
    { pattern: /^\./, message: 'Branch name cannot start with a dot' },
    { pattern: /\.$/, message: 'Branch name cannot end with a dot' },
    { pattern: /\.\./, message: 'Branch name cannot contain consecutive dots (..)' },
    { pattern: /\s/, message: 'Branch name cannot contain spaces' },
    {
      pattern: /[~^:?*[\]\\]/,
      message: 'Branch name cannot contain special characters: ~ ^ : ? * [ \\',
    },
    { pattern: /@{/, message: 'Branch name cannot contain @{' },
    { pattern: /\/$/, message: 'Branch name cannot end with a slash' },
    { pattern: /^\//, message: 'Branch name cannot start with a slash' },
    { pattern: /\/\//, message: 'Branch name cannot contain consecutive slashes' },
    { pattern: /\.lock$/, message: 'Branch name cannot end with .lock' },
  ];

  for (const { pattern, message } of invalidPatterns) {
    if (pattern.test(branchName)) {
      return { valid: false, error: message };
    }
  }

  // Check for ASCII control characters (NULL through UNIT SEPARATOR, and DEL)
  if (containsAsciiControlChars(branchName)) {
    return { valid: false, error: 'Branch name cannot contain control characters' };
  }

  return { valid: true };
}

/**
 * Normalize GitHub URLs for comparison
 * @param url - GitHub URL
 * @returns Normalized URL
 */
export function normalizeGitHubUrl(url: string): string {
  // Remove .git suffix
  let normalized = url.replace(/\.git$/, '');
  // Convert SSH to HTTPS format for comparison
  normalized = normalized.replace(/^git@github\.com:/, 'https://github.com/');
  // Remove trailing slash
  normalized = normalized.replace(/\/$/, '');
  return normalized.toLowerCase();
}

/**
 * Parse GitHub URL to extract owner and repo
 * @param url - GitHub URL (HTTPS or SSH)
 * @returns Parsed owner and repo
 */
export function parseGitHubUrl(url: string): GitHubUrlParts {
  // Handle HTTPS URLs: https://github.com/owner/repo or https://github.com/owner/repo.git
  // Handle SSH URLs: git@github.com:owner/repo or git@github.com:owner/repo.git
  const match = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/);
  if (!match) {
    throw new Error('Invalid GitHub URL format');
  }
  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/, ''),
  };
}

/**
 * Clean up a temporary project directory and its Claude session
 * @param projectPath - Path to the project directory
 * @param sessionId - Session ID to clean up
 */
export async function cleanupProject(
  projectPath: string,
  sessionId: string | null = null
): Promise<void> {
  const { promises: fs } = await import('fs');
  const path = await import('path');
  const os = await import('os');

  try {
    // Only clean up projects in the external-projects directory
    if (!projectPath.includes('.claude/external-projects')) {
      log.warn('Refusing to clean up non-external project', { path: projectPath });
      return;
    }

    log.info('Cleaning up project', { path: projectPath });
    await fs.rm(projectPath, { recursive: true, force: true });
    log.info('Project cleaned up');

    // Also clean up the Claude session directory if sessionId provided
    if (sessionId) {
      try {
        const sessionPath = path.join(os.homedir(), '.claude', 'sessions', sessionId);
        log.info('Cleaning up session directory', { path: sessionPath });
        await fs.rm(sessionPath, { recursive: true, force: true });
        log.info('Session directory cleaned up');
      } catch (error: unknown) {
        log.error('Failed to clean up session directory:', {
          err: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } catch (error: unknown) {
    log.error('Failed to clean up project:', { err: error });
  }
}
