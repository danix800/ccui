import express from 'express';

import { queryClaudeSDK } from '../../claude-sdk.js';

import type { ClaudeOptions, MessageWriter } from '../../claude-sdk.js';
import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { Request, Response, Router } from 'express';

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

      console.log('[AI Master Send] Request from session:', fromSessionId);

      try {
        // Find active AI Master session
        let aiMasterSession: UnknownRecord | null = null;
        for (const [_key, session] of ptySessionsMap) {
          const record = isRecord(session) ? session : null;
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

          console.log('[AI Master Send] Found active session:', aiMasterSessionId);

          const minimalWriter: MessageWriter = {
            send: (data: unknown) => {
              const type = isRecord(data) ? data.type : undefined;
              const err = isRecord(data) ? data.error : undefined;
              if (type === 'error') {
                console.error('[AI Master Send] Error:', err);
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
            console.error('[AI Master Send] Query error:', err)
          );

          res.json({
            success: true,
            action: 'sent_to_existing',
            sessionId: aiMasterSessionId,
            message: 'Message sent to active AI Master session',
          });
        } else if (createIfNotExists) {
          // Create new AI Master session
          console.log('[AI Master Send] No active session, creating new one...');

          const minimalWriter: MessageWriter = {
            send: (data: unknown) => {
              const type = isRecord(data) ? data.type : undefined;
              const err = isRecord(data) ? data.error : undefined;
              if (type === 'error') {
                console.error('[AI Master Send] Error:', err);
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
            console.error('[AI Master Send] Query error:', err)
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
        console.error('[AI Master Send] Error:', getErrorMessage(error));
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  return router;
}
