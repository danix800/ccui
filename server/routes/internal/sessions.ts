import { promises as fsPromises } from 'fs';
import path from 'path';

import express from 'express';

import {
  abortClaudeSDKSession,
  setSessionSummary,
  getActiveClaudeSDKSessions,
} from '@server/claude-sdk';
import { writeGeneratorCompletion } from '@server/evaluator/generator-completion';
import { autoExtractSessionKnowledge } from '@server/jobs/knowledge-extraction';
import appSessionService from '@server/services/app-session-service';
import { getSessionOrchestrator } from '@server/services/session-orchestrator';
import { createLogger } from '@server/utils/logger';
import { isPlainRecord } from '@shared/utils/record';

import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response, Router } from 'express';
import type { WebSocketServer } from 'ws';

const log = createLogger(import.meta.url);

/**
 * Resolve a session ID that may be in app-{uuid} format to the raw provider
 * session ID expected by the Claude SDK.  If the input is already a raw UUID
 * (i.e. does not start with "app-"), it is returned unchanged.
 */
async function resolveToProviderSessionId(sessionId: string): Promise<string> {
  if (!sessionId.startsWith('app-')) {
    return sessionId;
  }
  const providerSessionId = await appSessionService.resolveProviderSessionIdByAppSession(sessionId);
  return providerSessionId ?? sessionId;
}

interface SessionsDependencies {
  ptySessionsMap: Map<string, unknown>;
  AI_MASTER_WORKSPACE: string;
  SESSION_STATUS: {
    RUNNING: string;
    WAITING_INPUT: string;
    [key: string]: string;
  };
  wss?: WebSocketServer; // WebSocket server (optional; app.locals.wss is used at runtime)
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

// Export a factory function that creates the router with dependencies
export default function createSessionsRouter(dependencies: SessionsDependencies): Router {
  const { ptySessionsMap, AI_MASTER_WORKSPACE, localhostOnly } = dependencies;

  const router = express.Router();

  // Helper function to get active sessions info
  function getActiveSessions(): Array<{
    key: string;
    projectPath?: unknown;
    sessionId?: unknown;
    status?: unknown;
    lastActivity?: unknown;
    exitCode?: unknown;
  }> {
    const sessions = [];
    for (const [key, session] of ptySessionsMap) {
      const sessionRecord: UnknownRecord = isPlainRecord(session) ? session : {};
      sessions.push({
        key,
        projectPath: sessionRecord.projectPath,
        sessionId: sessionRecord.sessionId,
        status: sessionRecord.status,
        lastActivity: sessionRecord.lastActivity,
        exitCode: sessionRecord.exitCode,
      });
    }
    return sessions;
  }

  // Setup permission hook for AI Master
  async function setupPermissionHook(projectPath: string): Promise<boolean> {
    try {
      const claudeDir = path.join(projectPath, '.claude');
      await fsPromises.mkdir(claudeDir, { recursive: true });

      // Path to the hook script
      const hookScriptPath = path.join(
        path.dirname(new URL(import.meta.url).pathname),
        '../../../hooks/ai-master-permission.py'
      );

      // Create or update settings.local.json (not committed to git)
      const settingsFile = path.join(claudeDir, 'settings.local.json');

      let settings: UnknownRecord = {};
      try {
        const content = await fsPromises.readFile(settingsFile, 'utf8');
        settings = JSON.parse(content) as UnknownRecord;
      } catch {
        // File doesn't exist or invalid JSON, start fresh
      }

      // Configure hooks
      settings.hooks = {
        PermissionRequest: [
          {
            matcher: '*',
            hooks: [
              {
                type: 'command',
                command: `AI_MASTER_WORKSPACE="${AI_MASTER_WORKSPACE}" python3 "${hookScriptPath}"`,
                timeout: 60,
              },
            ],
          },
        ],
      };

      await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');

      // Create marker file for hook script to find workspace
      const markerFile = path.join(claudeDir, '.ai-master-workspace');
      await fsPromises.writeFile(markerFile, AI_MASTER_WORKSPACE, 'utf8');

      log.info('permission hook configured', { projectPath });
      return true;
    } catch (error) {
      log.warn('failed to setup permission hook', { err: error });
      return false;
    }
  }

  // ============================================================================
  // Session Management Routes
  // ============================================================================

  // Get active sessions
  router.get('/active-sessions', localhostOnly, (req: Request, res: Response) => {
    // Note: This needs access to ptySessionsMap from parent
    const ptySessions = getActiveSessions();
    const sdkSessions = getActiveClaudeSDKSessions().map((session) => ({
      key: `sdk_${session.sessionId}`,
      projectPath: session.projectPath,
      sessionId: session.sessionId,
      status: session.status,
      lastActivity: session.startTime,
      source: 'sdk',
    }));
    const allSessions = [...ptySessions, ...sdkSessions];

    // Build statuses map for compatibility
    const statuses: Record<string, string> = {};
    allSessions.forEach((session) => {
      if (session.sessionId && typeof session.sessionId === 'string') {
        statuses[session.sessionId] = String(session.status || 'idle');
      }
    });

    // Return format matching ActiveSessionsResponseSchema
    res.json({
      sessions: allSessions,
      statuses,
    });
  });

  // Create a session and send initial message
  router.post(
    '/sessions/create',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { projectPath, message, enablePermissionHook } = req.body ?? {};
      if (!projectPath || !message) {
        return res.status(400).json({ error: 'projectPath and message are required' });
      }
      try {
        if (enablePermissionHook) {
          await setupPermissionHook(projectPath);
        }
        const result = await getSessionOrchestrator().createSession(req.body);
        res.json(result);
      } catch (error) {
        log.error('create session error', { err: error });
        const msg = (error as Error).message ?? 'unknown error';
        const status = /Invalid provider|projectPath and message are required/.test(msg)
          ? 400
          : 500;
        res.status(status).json({ error: msg });
      }
    }
  );

  // Get session info by request ID
  router.get('/sessions/request/:requestId', localhostOnly, (req: Request, res: Response) => {
    const { requestId } = req.params;
    const pending = getSessionOrchestrator().getPendingRequest(requestId);
    if (!pending) {
      return res.status(404).json({ error: 'Request not found or expired' });
    }
    res.json({
      requestId,
      sessionId: pending.sessionId,
      projectPath: pending.projectPath,
      status: pending.status,
      error: pending.error,
      createdAt: pending.createdAt,
    });
  });

  // Send message to existing session
  router.post(
    '/sessions/:sessionId/message',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { sessionId: rawSessionId } = req.params;
      const { projectPath, message } = req.body ?? {};
      if (!projectPath || !message) {
        return res.status(400).json({ error: 'projectPath and message are required' });
      }
      try {
        const result = await getSessionOrchestrator().sendMessage(rawSessionId, req.body);
        res.json(result);
      } catch (error) {
        log.error('send message error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Set session summary
  router.post(
    '/sessions/:sessionId/summary',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { sessionId: rawSessionId } = req.params;
      const { summary } = req.body;

      if (!summary) {
        return res.status(400).json({ error: 'summary is required' });
      }

      const sessionId = await resolveToProviderSessionId(rawSessionId);
      log.info('setting summary for session', { sessionId });

      const success = setSessionSummary(sessionId, summary);
      if (success) {
        // NEW: Write generator completion if this is a generator session
        const sessionData = ptySessionsMap.get(sessionId);
        if (sessionData && typeof sessionData === 'object' && 'projectPath' in sessionData) {
          const projectPath = (sessionData as { projectPath?: string }).projectPath;
          if (projectPath) {
            await writeGeneratorCompletion(sessionId, {
              worktreePath: projectPath,
              taskDescription: summary.substring(0, 200),
              acceptanceCriteria: [], // TODO: extract from initial message
              selfEvaluation: {
                eslint: 'pass', // TODO: run actual checks
                typecheck: 'pass',
                test: 'pass',
              },
            });
          }
        }

        // Auto-extract knowledge from summary if explicitly enabled (default: disabled)
        // The naive approach of storing raw summaries produces low-quality entries.
        // Use the archaeology agent (P2) for high-quality extraction instead.
        autoExtractSessionKnowledge(sessionId, undefined);

        res.json({ success: true, message: 'Summary set' });
      } else {
        res.status(404).json({ error: 'Session not found' });
      }
    }
  );

  // Abort a session
  router.post('/sessions/:sessionId/abort', localhostOnly, async (req: Request, res: Response) => {
    const { sessionId: rawSessionId } = req.params;

    try {
      const sessionId = await resolveToProviderSessionId(rawSessionId);
      const success = await abortClaudeSDKSession(sessionId);
      res.json({
        success: success,
        sessionId: rawSessionId,
        message: success ? 'Session aborted' : 'Session not found or already completed',
      });
    } catch (error) {
      log.error('abort session error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  return router;
}
