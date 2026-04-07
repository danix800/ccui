import express from 'express';

import { queryClaudeSDK } from '@server/claude-sdk';
import { createLogger } from '@server/utils/logger';
import { isPlainRecord } from '@shared/utils/record';

import type { ClaudeOptions, MessageWriter } from '@server/claude-sdk';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response, Router } from 'express';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

interface AiMasterDependencies {
  ptySessionsMap: Map<string, unknown>;
  AI_MASTER_WORKSPACE: string;
  SESSION_STATUS: {
    RUNNING: string;
    WAITING_INPUT: string;
    [key: string]: string;
  };
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

// Export a factory function that creates the router with dependencies
export default function createAiMasterRouter(dependencies: AiMasterDependencies): Router {
  const { ptySessionsMap, AI_MASTER_WORKSPACE, SESSION_STATUS, localhostOnly } = dependencies;

  const router = express.Router();

  const log = createLogger(import.meta.url);

  // Special prefix marker for AI Master messages
  const AI_MASTER_MESSAGE_MARKER = '[AI Master] ';

  // ============================================================================
  // AI Master Communication Routes
  // ============================================================================

  // Send message to AI Master (finds or creates session)
  router.post(
    '/ai-master/send',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { fromSessionId, fromProjectPath, message, createIfNotExists = true } = req.body;

      if (!fromSessionId || !message) {
        return res.status(400).json({ error: 'fromSessionId and message are required' });
      }

      log.info('AI Master Send: Request from session:', fromSessionId);

      try {
        // Find active AI Master session
        let aiMasterSession: UnknownRecord | null = null;
        for (const [_key, session] of ptySessionsMap) {
          const record = isPlainRecord(session) ? session : null;
          const projectPath =
            record && typeof record.projectPath === 'string' ? record.projectPath : null;
          const status = record && typeof record.status === 'string' ? record.status : null;
          if (projectPath && projectPath.includes('.claude-code-ui/ai-master')) {
            if (status === SESSION_STATUS.RUNNING || status === SESSION_STATUS.WAITING_INPUT) {
              aiMasterSession = record;
              break;
            }
          }
        }

        // Format the message with sender info
        const formattedMessage = `**Message from Child Session**

**From Session**: ${fromSessionId}
**From Project**: ${fromProjectPath || 'Unknown'}

${message}`;

        if (aiMasterSession) {
          // Send to existing AI Master session
          const aiMasterSessionId =
            typeof aiMasterSession.sessionId === 'string' ? aiMasterSession.sessionId : null;
          const aiMasterProjectPath =
            typeof aiMasterSession.projectPath === 'string' ? aiMasterSession.projectPath : null;

          log.info('AI Master Send: Found active session', {
            sessionId: aiMasterSessionId ?? undefined,
          });

          const minimalWriter: MessageWriter = {
            send: (data: unknown) => {
              const type = isPlainRecord(data) ? data.type : undefined;
              const err = isPlainRecord(data) ? data.error : undefined;
              if (type === 'error') {
                log.error('AI Master Send: Error:', { err });
              }
            },
            setSessionId: () => {},
            getSessionId: () => aiMasterSessionId,
          };

          const options: ClaudeOptions = {
            cwd: aiMasterProjectPath ?? undefined,
            sessionId: aiMasterSessionId ?? undefined,
          };

          const markedMessage = AI_MASTER_MESSAGE_MARKER + formattedMessage;

          queryClaudeSDK(markedMessage, options, minimalWriter).catch((err) =>
            log.error('AI Master Send: Query error:', { err })
          );

          res.json({
            success: true,
            action: 'sent_to_existing',
            sessionId: aiMasterSessionId,
            message: 'Message sent to active AI Master session',
          });
        } else if (createIfNotExists) {
          // Create new AI Master session
          log.info('AI Master Send: No active session, creating new one...');

          const minimalWriter: MessageWriter = {
            send: (data: unknown) => {
              const type = isPlainRecord(data) ? data.type : undefined;
              const err = isPlainRecord(data) ? data.error : undefined;
              if (type === 'error') {
                log.error('AI Master Send: Error:', { err });
              }
            },
            setSessionId: () => {},
            getSessionId: () => null,
          };

          const options: ClaudeOptions = {
            cwd: AI_MASTER_WORKSPACE,
            permissionPolicy: { mode: 'auto_safe' as const },
          };

          const markedMessage = AI_MASTER_MESSAGE_MARKER + formattedMessage;

          queryClaudeSDK(markedMessage, options, minimalWriter).catch((err) =>
            log.error('AI Master Send: Query error:', { err })
          );

          res.json({
            success: true,
            action: 'created_new',
            message: 'New AI Master session created with message',
          });
        } else {
          res.json({
            success: false,
            action: 'no_session',
            message: 'No active AI Master session found and createIfNotExists is false',
          });
        }
      } catch (error: unknown) {
        log.error('AI Master Send: Error:', { err: getErrorMessage(error) });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  return router;
}
