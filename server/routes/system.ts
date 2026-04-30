import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import express from 'express';

import { getHeadCommitShort } from '@server/utils/gitConfig';
import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

/**
 * Environment variables for read-only git operations.
 * Prevents index.lock creation during status/rev-parse calls.
 */
const GIT_READONLY_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };

const router = express.Router();

// interface UserInfo {
//   id: number;
//   username: string;
// }

// Public health check endpoint (no authentication required)
router.get('/health', (req: Request, res: Response): void => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Test identity endpoint — allows test setup to verify it's talking to a test server
router.get('/health/identity', (req: Request, res: Response): void => {
  res.json({
    status: 'ok',
    nodeEnv: process.env.NODE_ENV || 'development',
    isTestServer: process.env.NODE_ENV === 'test',
    pid: process.pid,
  });
});

// Public version endpoint (no authentication required)
// Returns startup commit (from .claude-code-ui/dev-server.json) + current HEAD commit + dirty state
router.get('/api/version', (req: Request, res: Response): void => {
  try {
    // Get current git branch
    let branch = '';
    try {
      branch = execSync('git rev-parse --abbrev-ref HEAD', {
        encoding: 'utf-8',
        env: GIT_READONLY_ENV,
      }).trim();
    } catch {
      branch = 'unknown';
    }

    // Get current HEAD commit (what's on disk now)
    const headCommit = getHeadCommitShort();

    // Check if working tree is dirty
    let dirty = false;
    try {
      const status = execSync('git status --porcelain', {
        encoding: 'utf-8',
        env: GIT_READONLY_ENV,
      }).trim();
      dirty = status.length > 0;
    } catch {
      // Ignore
    }

    // Read startup commit from .claude-code-ui/dev-server.json (what the running server was started from)
    let startedCommit = headCommit; // fallback: assume same as HEAD
    try {
      const stateFile = path.resolve('.claude-code-ui', 'dev-server.json');
      if (fs.existsSync(stateFile)) {
        const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        if (state.server?.commitSha) {
          startedCommit = state.server.commitSha;
        }
      }
    } catch {
      // Ignore
    }

    // Optionally get tag if on a tagged commit
    let tag: string | undefined;
    try {
      tag = execSync('git describe --exact-match --tags 2>/dev/null', {
        encoding: 'utf-8',
        env: GIT_READONLY_ENV,
      }).trim();
    } catch {
      // Not on a tagged commit
    }

    const drifted = startedCommit !== headCommit;

    const response: {
      branch: string;
      startedCommit: string;
      headCommit: string;
      dirty: boolean;
      drifted: boolean;
      tag?: string;
    } = {
      branch,
      startedCommit,
      headCommit,
      dirty,
      drifted,
    };

    if (tag) {
      response.tag = tag;
    }

    res.json(response);
  } catch (error: unknown) {
    log.error('Version endpoint error', { err: error });
    res.status(500).json({
      error: 'Failed to retrieve version information',
    });
  }
});

export default router;
