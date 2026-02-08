import express, { Request, Response, Router } from 'express';
import { queryClaudeSDK } from '../../claude-sdk.js';

interface AiMasterDependencies {
    ptySessionsMap: Map<string, any>;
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
    router.post('/ai-master/send', localhostOnly, express.json(), async (req: Request, res: Response) => {
        const { fromSessionId, fromProjectPath, message, createIfNotExists = true } = req.body;

        if (!fromSessionId || !message) {
            return res.status(400).json({ error: 'fromSessionId and message are required' });
        }

        console.log('[AI Master Send] Request from session:', fromSessionId);

        try {
            // Find active AI Master session
            let aiMasterSession: any = null;
            for (const [key, session] of ptySessionsMap) {
                if (session.projectPath && session.projectPath.includes('.claude-code-ui/ai-master')) {
                    if (session.status === SESSION_STATUS.RUNNING || session.status === SESSION_STATUS.WAITING_INPUT) {
                        aiMasterSession = session;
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
                console.log('[AI Master Send] Found active session:', aiMasterSession.sessionId);

                const minimalWriter = {
                    send: (data: any) => {
                        if (data.type === 'error') {
                            console.error('[AI Master Send] Error:', data.error);
                        }
                    },
                    setSessionId: () => {},
                    getSessionId: () => aiMasterSession.sessionId
                };

                const options = {
                    cwd: aiMasterSession.projectPath,
                    projectPath: aiMasterSession.projectPath,
                    sessionId: aiMasterSession.sessionId,
                    resume: true
                };

                const markedMessage = AI_MASTER_MESSAGE_MARKER + formattedMessage;

                queryClaudeSDK(markedMessage, options, minimalWriter)
                    .catch(err => console.error('[AI Master Send] Query error:', err));

                res.json({
                    success: true,
                    action: 'sent_to_existing',
                    sessionId: aiMasterSession.sessionId,
                    message: 'Message sent to active AI Master session'
                });
            } else if (createIfNotExists) {
                // Create new AI Master session
                console.log('[AI Master Send] No active session, creating new one...');

                const minimalWriter = {
                    send: (data: any) => {
                        if (data.type === 'error') {
                            console.error('[AI Master Send] Error:', data.error);
                        }
                    },
                    setSessionId: () => {},
                    getSessionId: () => null
                };

                const options = {
                    cwd: AI_MASTER_WORKSPACE,
                    projectPath: AI_MASTER_WORKSPACE,
                    permissionPolicy: { mode: 'auto_safe' }
                };

                const markedMessage = AI_MASTER_MESSAGE_MARKER + formattedMessage;

                queryClaudeSDK(markedMessage, options, minimalWriter)
                    .catch(err => console.error('[AI Master Send] Query error:', err));

                res.json({
                    success: true,
                    action: 'created_new',
                    message: 'New AI Master session created with message'
                });
            } else {
                res.json({
                    success: false,
                    action: 'no_session',
                    message: 'No active AI Master session found and createIfNotExists is false'
                });
            }
        } catch (error) {
            console.error('[AI Master Send] Error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    return router;
}