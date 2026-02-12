import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import * as path from 'path';

import * as express from 'express';

import { addProjectManually } from '../../projects.js';

import { validateWorkspacePath, getGithubTokenById, sanitizeGitError } from './utils.js';

import type { Request, Response, RequestHandler } from 'express';

const router: express.Router = express.Router();

// Helper type to access user from request (set by auth middleware)
type UserInfo = {
  id: number;
};

// Define interfaces for request types
interface CloneQueryParams {
  path?: string;
  githubUrl?: string;
  githubTokenId?: string;
  newGithubToken?: string;
  [key: string]: string | undefined;
}

// Define SSE event types
interface SSEEvent {
  type: 'progress' | 'complete' | 'error';
  message?: string;
  project?: any;
}

/**
 * Clone repository with progress streaming (SSE)
 * GET /api/projects/clone-progress
 */
router.get('/clone-progress', (async (req: Request, res: Response) => {
  const user = (req as Request & { user: UserInfo }).user;
  const query = req.query as CloneQueryParams;
  const { path: workspacePath, githubUrl, githubTokenId, newGithubToken } = query;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (type: SSEEvent['type'], data: Omit<SSEEvent, 'type'>) => {
    res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
  };

  try {
    if (!workspacePath || !githubUrl) {
      sendEvent('error', { message: 'workspacePath and githubUrl are required' });
      res.end();
      return;
    }

    const validation = await validateWorkspacePath(workspacePath);
    if (!validation.valid) {
      sendEvent('error', { message: validation.error });
      res.end();
      return;
    }

    const absolutePath = validation.resolvedPath;
    if (!absolutePath) {
      sendEvent('error', { message: 'Invalid workspace path' });
      res.end();
      return;
    }

    await fs.mkdir(absolutePath, { recursive: true });

    let githubToken: string | null = null;
    if (githubTokenId) {
      const token = await getGithubTokenById(parseInt(githubTokenId), user.id);
      if (!token) {
        await fs.rm(absolutePath, { recursive: true, force: true });
        sendEvent('error', { message: 'GitHub token not found' });
        res.end();
        return;
      }
      githubToken = token.github_token;
    } else if (newGithubToken) {
      githubToken = newGithubToken;
    }

    const normalizedUrl = githubUrl.replace(/\/+$/, '').replace(/\.git$/, '');
    const repoName = normalizedUrl.split('/').pop() || 'repository';
    const clonePath = path.join(absolutePath, repoName);

    // Check if clone destination already exists to prevent data loss
    try {
      await fs.access(clonePath);
      sendEvent('error', {
        message: `Directory "${repoName}" already exists. Please choose a different location or remove the existing directory.`,
      });
      res.end();
      return;
    } catch (_err) {
      // Directory doesn't exist, which is what we want
    }

    let cloneUrl: string = githubUrl;
    if (githubToken) {
      try {
        const url = new URL(githubUrl);
        url.username = githubToken;
        url.password = '';
        cloneUrl = url.toString();
      } catch (_error) {
        // SSH URL or invalid - use as-is
      }
    }

    sendEvent('progress', { message: `Cloning into '${repoName}'...` });

    const gitProcess = spawn('git', ['clone', '--progress', cloneUrl, clonePath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
      },
    });

    let lastError: string = '';

    gitProcess.stdout.on('data', (data) => {
      const message = data.toString().trim();
      if (message) {
        sendEvent('progress', { message });
      }
    });

    gitProcess.stderr.on('data', (data) => {
      const message = data.toString().trim();
      lastError = message;
      if (message) {
        sendEvent('progress', { message });
      }
    });

    gitProcess.on('close', async (code: number | null) => {
      if (code === 0) {
        try {
          const project = await addProjectManually(clonePath);
          sendEvent('complete', { project, message: 'Repository cloned successfully' });
        } catch (error: any) {
          sendEvent('error', {
            message: `Clone succeeded but failed to add project: ${error.message}`,
          });
        }
      } else {
        const sanitizedError = sanitizeGitError(lastError, githubToken);
        let errorMessage = 'Git clone failed';
        if (
          lastError.includes('Authentication failed') ||
          lastError.includes('could not read Username')
        ) {
          errorMessage = 'Authentication failed. Please check your credentials.';
        } else if (lastError.includes('Repository not found')) {
          errorMessage = 'Repository not found. Please check the URL and ensure you have access.';
        } else if (lastError.includes('already exists')) {
          errorMessage = 'Directory already exists';
        } else if (sanitizedError) {
          errorMessage = sanitizedError;
        }
        try {
          await fs.rm(clonePath, { recursive: true, force: true });
        } catch (cleanupError: any) {
          console.error(
            'Failed to clean up after clone failure:',
            sanitizeGitError(cleanupError.message, githubToken)
          );
        }
        sendEvent('error', { message: errorMessage });
      }
      res.end();
    });

    gitProcess.on('error', (error: any) => {
      if (error.code === 'ENOENT') {
        sendEvent('error', { message: 'Git is not installed or not in PATH' });
      } else {
        sendEvent('error', { message: error.message });
      }
      res.end();
    });

    req.on('close', () => {
      gitProcess.kill();
    });
  } catch (error: any) {
    sendEvent('error', { message: error.message });
    res.end();
  }
}) as RequestHandler);

export default router;
