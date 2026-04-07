import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import express from 'express';

import { createLogger } from '@server/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';
import type { ChildProcess } from 'child_process';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

interface AuthStatusResponse {
  authenticated: boolean;
  email: string | null;
  error?: string;
  output?: string;
}

interface ClaudeCredentials {
  claudeAiOauth?: {
    accessToken?: string;
    expiresAt?: number;
  };
  email?: string;
  user?: string;
}

interface CodexAuth {
  tokens?: {
    id_token?: string;
    access_token?: string;
  };
  OPENAI_API_KEY?: string;
}

interface JWTPayload {
  email?: string;
  user?: string;
}

type JwtPayload = JWTPayload & UnknownRecord;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

router.get('/claude/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const credentialsResult = await checkClaudeCredentials();

    if (credentialsResult.authenticated) {
      res.json({
        authenticated: true,
        email: credentialsResult.email || 'Authenticated',
        method: 'credentials_file',
      });
      return;
    }

    res.json({
      authenticated: false,
      email: null,
      error: credentialsResult.error || 'Not authenticated',
    });
  } catch (error: unknown) {
    log.error('Error checking Claude auth status', { err: getErrorMessage(error) });
    res.status(500).json({
      authenticated: false,
      email: null,
      error: getErrorMessage(error),
    });
  }
});

router.get('/cursor/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await checkCursorStatus();

    res.json({
      authenticated: result.authenticated,
      email: result.email,
      error: result.error,
    });
  } catch (error: unknown) {
    log.error('Error checking Cursor auth status', { err: getErrorMessage(error) });
    res.status(500).json({
      authenticated: false,
      email: null,
      error: getErrorMessage(error),
    });
  }
});

router.get('/codex/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await checkCodexCredentials();

    res.json({
      authenticated: result.authenticated,
      email: result.email,
      error: result.error,
    });
  } catch (error: unknown) {
    log.error('Error checking Codex auth status', { err: getErrorMessage(error) });
    res.status(500).json({
      authenticated: false,
      email: null,
      error: getErrorMessage(error),
    });
  }
});

async function checkClaudeCredentials(): Promise<AuthStatusResponse> {
  try {
    const credPath = path.join(os.homedir(), '.claude', '.credentials.json');
    const content = await fs.readFile(credPath, 'utf8');
    const creds: ClaudeCredentials = JSON.parse(content);

    const oauth = creds.claudeAiOauth;
    if (oauth && oauth.accessToken) {
      const isExpired = oauth.expiresAt && Date.now() >= oauth.expiresAt;

      if (!isExpired) {
        return {
          authenticated: true,
          email: creds.email || creds.user || null,
        };
      }
    }

    return {
      authenticated: false,
      email: null,
    };
  } catch (_error) {
    return {
      authenticated: false,
      email: null,
    };
  }
}

function checkCursorStatus(): Promise<AuthStatusResponse> {
  return new Promise((resolve) => {
    let processCompleted = false;

    const timeout = setTimeout(() => {
      if (!processCompleted) {
        processCompleted = true;
        if (childProcess) {
          childProcess.kill();
        }
        resolve({
          authenticated: false,
          email: null,
          error: 'Command timeout',
        });
      }
    }, 5000);

    let childProcess: ChildProcess;
    try {
      childProcess = spawn('cursor-agent', ['status']);
    } catch (_err) {
      clearTimeout(timeout);
      processCompleted = true;
      resolve({
        authenticated: false,
        email: null,
        error: 'Cursor CLI not found or not installed',
      });
      return;
    }

    let stdout = '';
    let stderr = '';

    childProcess.stdout?.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    childProcess.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    childProcess.on('close', (code: number | null) => {
      if (processCompleted) return;
      processCompleted = true;
      clearTimeout(timeout);

      if (code === 0) {
        const emailMatch = stdout.match(
          /Logged in as ([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i
        );

        if (emailMatch) {
          resolve({
            authenticated: true,
            email: emailMatch[1],
            output: stdout,
          });
        } else if (stdout.includes('Logged in')) {
          resolve({
            authenticated: true,
            email: 'Logged in',
            output: stdout,
          });
        } else {
          resolve({
            authenticated: false,
            email: null,
            error: 'Not logged in',
          });
        }
      } else {
        resolve({
          authenticated: false,
          email: null,
          error: stderr || 'Not logged in',
        });
      }
    });

    childProcess.on('error', (_err: Error) => {
      if (processCompleted) return;
      processCompleted = true;
      clearTimeout(timeout);

      resolve({
        authenticated: false,
        email: null,
        error: 'Cursor CLI not found or not installed',
      });
    });
  });
}

async function checkCodexCredentials(): Promise<AuthStatusResponse> {
  try {
    const authPath = path.join(os.homedir(), '.codex', 'auth.json');
    const content = await fs.readFile(authPath, 'utf8');
    const auth: CodexAuth = JSON.parse(content);

    // Tokens are nested under 'tokens' key
    const tokens = auth.tokens || {};

    // Check for valid tokens (id_token or access_token)
    if (tokens.id_token || tokens.access_token) {
      // Try to extract email from id_token JWT payload
      let email: string = 'Authenticated';
      if (tokens.id_token) {
        try {
          // JWT is base64url encoded: header.payload.signature
          const parts = tokens.id_token.split('.');
          if (parts.length >= 2) {
            // Decode the payload (second part)
            const payload: JwtPayload = JSON.parse(
              Buffer.from(parts[1], 'base64url').toString('utf8')
            );
            email = payload.email || payload.user || 'Authenticated';
          }
        } catch (_parseError) {
          // If JWT decoding fails, use fallback
          email = 'Authenticated';
        }
      }

      return {
        authenticated: true,
        email,
      };
    }

    // Also check for OPENAI_API_KEY as fallback auth method
    if (auth.OPENAI_API_KEY) {
      return {
        authenticated: true,
        email: 'API Key Auth',
      };
    }

    return {
      authenticated: false,
      email: null,
      error: 'No valid tokens found',
    };
  } catch (_error: unknown) {
    const code = (_error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return {
        authenticated: false,
        email: null,
        error: 'Codex not configured',
      };
    }
    return {
      authenticated: false,
      email: null,
      error: getErrorMessage(_error),
    };
  }
}

export default router;
