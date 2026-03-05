import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { UnknownRecord } from '../../utils/unknown-record.js';

// Configure allowed workspace root (defaults to user's home directory)
export const WORKSPACES_ROOT: string = process.env.WORKSPACES_ROOT || os.homedir();

// System-critical paths that should never be used as workspace directories
export const FORBIDDEN_PATHS: string[] = [
  // Unix
  '/',
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/dev',
  '/proc',
  '/sys',
  '/var',
  '/boot',
  '/root',
  '/lib',
  '/lib64',
  '/opt',
  '/tmp',
  '/run',
  // Windows
  'C:\\Windows',
  'C:\\Program Files',
  'C:\\Program Files (x86)',
  'C:\\ProgramData',
  'C:\\System Volume Information',
  'C:\\$Recycle.Bin',
];

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

// Define interfaces for return types
interface ValidationResult {
  valid: boolean;
  resolvedPath?: string;
  error?: string;
}

interface GitHubToken {
  id: number;
  user_id: number;
  credential_type: string;
  credential_value: string;
  is_active: number;
  github_token: string;
}

interface CloneResult {
  stdout: string;
  stderr: string;
}

/**
 * Sanitize git error messages to remove sensitive tokens
 * @param message - The error message
 * @param token - The token to sanitize
 * @returns Sanitized message
 */
export function sanitizeGitError(message: string, token?: string | null): string {
  if (!message || !token) return message;
  return message.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '***');
}

/**
 * Validates that a path is safe for workspace operations
 * @param requestedPath - The path to validate
 * @returns Promise with validation result
 */
export async function validateWorkspacePath(requestedPath: string): Promise<ValidationResult> {
  try {
    // Resolve to absolute path
    const absolutePath = path.resolve(requestedPath);

    // Check if path is a forbidden system directory
    const normalizedPath = path.normalize(absolutePath);
    if (FORBIDDEN_PATHS.includes(normalizedPath) || normalizedPath === '/') {
      return {
        valid: false,
        error: 'Cannot use system-critical directories as workspace locations',
      };
    }

    // Additional check for paths starting with forbidden directories
    for (const forbidden of FORBIDDEN_PATHS) {
      if (normalizedPath === forbidden || normalizedPath.startsWith(forbidden + path.sep)) {
        // Exception: /var/tmp and similar user-accessible paths might be allowed
        // but /var itself and most /var subdirectories should be blocked
        if (
          forbidden === '/var' &&
          (normalizedPath.startsWith('/var/tmp') || normalizedPath.startsWith('/var/folders'))
        ) {
          continue; // Allow these specific cases
        }

        return {
          valid: false,
          error: `Cannot create workspace in system directory: ${forbidden}`,
        };
      }
    }

    // Try to resolve the real path (following symlinks)
    let realPath: string;
    try {
      // Check if path exists to resolve real path
      await fs.access(absolutePath);
      realPath = await fs.realpath(absolutePath);
    } catch (error: unknown) {
      if (getErrorCode(error) === 'ENOENT') {
        // Path doesn't exist yet - check parent directory
        const parentPath = path.dirname(absolutePath);
        try {
          const parentRealPath = await fs.realpath(parentPath);

          // Reconstruct the full path with real parent
          realPath = path.join(parentRealPath, path.basename(absolutePath));
        } catch (parentError: unknown) {
          if (getErrorCode(parentError) === 'ENOENT') {
            // Parent doesn't exist either - use the absolute path as-is
            // We'll validate it's within allowed root
            realPath = absolutePath;
          } else {
            throw parentError;
          }
        }
      } else {
        throw error;
      }
    }

    // Resolve the workspace root to its real path
    const resolvedWorkspaceRoot = await fs.realpath(WORKSPACES_ROOT);

    // Ensure the resolved path is contained within the allowed workspace root
    if (
      !realPath.startsWith(resolvedWorkspaceRoot + path.sep) &&
      realPath !== resolvedWorkspaceRoot
    ) {
      return {
        valid: false,
        error: `Workspace path must be within the allowed workspace root: ${WORKSPACES_ROOT}`,
      };
    }

    // Additional symlink check for existing paths
    try {
      await fs.access(absolutePath);
      const stats = await fs.lstat(absolutePath);

      if (stats.isSymbolicLink()) {
        // Verify symlink target is also within allowed root
        const linkTarget = await fs.readlink(absolutePath);
        const resolvedTarget = path.resolve(path.dirname(absolutePath), linkTarget);
        const realTarget = await fs.realpath(resolvedTarget);

        if (
          !realTarget.startsWith(resolvedWorkspaceRoot + path.sep) &&
          realTarget !== resolvedWorkspaceRoot
        ) {
          return {
            valid: false,
            error: 'Symlink target is outside the allowed workspace root',
          };
        }
      }
    } catch (error: unknown) {
      if (getErrorCode(error) !== 'ENOENT') {
        throw error;
      }
      // Path doesn't exist - that's fine for new workspace creation
    }

    return {
      valid: true,
      resolvedPath: realPath,
    };
  } catch (error: unknown) {
    return {
      valid: false,
      error: `Path validation failed: ${getErrorMessage(error)}`,
    };
  }
}

/**
 * Helper function to get GitHub token from database
 */
export async function getGithubTokenById(
  tokenId: number,
  userId: number
): Promise<GitHubToken | null> {
  const { db } = await import('../../database/db.js');

  const credential = db
    .prepare(
      'SELECT * FROM user_credentials WHERE id = ? AND user_id = ? AND credential_type = ? AND is_active = 1'
    )
    .get(tokenId, userId, 'github_token') as
    | {
        credential_value: string;
        id: number;
        user_id: number;
        credential_type: string;
        is_active: number;
      }
    | undefined;

  // Return in the expected format (github_token field for compatibility)
  if (credential) {
    return {
      ...credential,
      github_token: credential.credential_value,
    };
  }

  return null;
}

/**
 * Helper function to clone a GitHub repository
 */
export function cloneGitHubRepository(
  githubUrl: string,
  destinationPath: string,
  githubToken: string | null = null
): Promise<CloneResult> {
  return new Promise((resolve, reject) => {
    let cloneUrl: string = githubUrl;

    if (githubToken) {
      try {
        const url = new URL(githubUrl);
        url.username = githubToken;
        url.password = '';
        cloneUrl = url.toString();
      } catch (_error) {
        // SSH URL - use as-is
      }
    }

    const gitProcess = spawn('git', ['clone', '--progress', cloneUrl, destinationPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
      },
    });

    let stdout: string = '';
    let stderr: string = '';

    gitProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    gitProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    gitProcess.on('close', (code: number | null) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        let errorMessage = 'Git clone failed';

        if (
          stderr.includes('Authentication failed') ||
          stderr.includes('could not read Username')
        ) {
          errorMessage = 'Authentication failed. Please check your GitHub token.';
        } else if (stderr.includes('Repository not found')) {
          errorMessage = 'Repository not found. Please check the URL and ensure you have access.';
        } else if (stderr.includes('already exists')) {
          errorMessage = 'Directory already exists';
        } else if (stderr) {
          errorMessage = stderr;
        }

        reject(new Error(errorMessage));
      }
    });

    gitProcess.on('error', (error: unknown) => {
      if (getErrorCode(error) === 'ENOENT') {
        reject(new Error('Git is not installed or not in PATH'));
      } else {
        reject(error instanceof Error ? error : new Error(getErrorMessage(error)));
      }
    });
  });
}
