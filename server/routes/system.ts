import { execSync, spawn } from 'child_process';
import path from 'path';

import express from 'express';

import { authenticateToken } from '@server/middleware/auth';

import type { ChildProcess } from 'child_process';
import type { Request, Response, RequestHandler } from 'express';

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

// System update endpoint
router.post('/api/system/update', authenticateToken, (async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    // Get the project root directory (parent of server directory)
    const projectRoot = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..');

    console.log('Starting system update from directory:', projectRoot);

    // Run the update command
    const updateCommand = 'git checkout main && git pull && npm install';

    const child: ChildProcess = spawn('sh', ['-c', updateCommand], {
      cwd: projectRoot,
      env: process.env,
    });

    let output = '';
    let errorOutput = '';

    child.stdout?.on('data', (data: Buffer) => {
      const text = data.toString();
      output += text;
      console.log('Update output:', text);
    });

    child.stderr?.on('data', (data: Buffer) => {
      const text = data.toString();
      errorOutput += text;
      console.error('Update error:', text);
    });

    child.on('close', (code: number | null) => {
      if (code === 0) {
        res.json({
          success: true,
          output: output || 'Update completed successfully',
          message: 'Update completed. Please restart the server to apply changes.',
        });
      } else {
        res.status(500).json({
          success: false,
          error: 'Update command failed',
          output: output,
          errorOutput: errorOutput,
        });
      }
    });

    child.on('error', (error: Error) => {
      console.error('Update process error:', error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    });
  } catch (error: unknown) {
    console.error('System update error:', error);
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
}) as RequestHandler);

export default router;
