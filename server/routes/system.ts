import { execSync } from 'child_process';

import express from 'express';

import type { Request, Response } from 'express';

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

// Public version endpoint (no authentication required)
router.get('/api/version', (req: Request, res: Response): void => {
  try {
    // Get git branch or tag
    let branch = '';
    try {
      branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8' }).trim();
    } catch {
      // Fallback if git command fails
      branch = 'unknown';
    }

    // Get short commit SHA
    let commitSha = '';
    try {
      commitSha = execSync('git rev-parse --short=7 HEAD', { encoding: 'utf-8' }).trim();
    } catch {
      commitSha = 'unknown';
    }

    // Optionally get tag if on a tagged commit
    let tag: string | undefined;
    try {
      tag = execSync('git describe --exact-match --tags 2>/dev/null', { encoding: 'utf-8' }).trim();
    } catch {
      // Not on a tagged commit, tag remains undefined
    }

    const response: { branch: string; commitSha: string; tag?: string } = {
      branch,
      commitSha,
    };

    if (tag) {
      response.tag = tag;
    }

    res.json(response);
  } catch (error: unknown) {
    console.error('Version endpoint error:', error);
    res.status(500).json({
      error: 'Failed to retrieve version information',
    });
  }
});

export default router;
