import express, { Request, Response, Router } from 'express';
import path from 'path';
import { promises as fsPromises } from 'fs';
import { queryClaudeSDK, abortClaudeSDKSession, getActiveClaudeSDKSessions, setSessionSummary, getSessionPermissionPolicy } from '../../claude-sdk.js';
import { sessionMetadataDb } from '../../database/db.js';

interface SessionsDependencies {
    ptySessionsMap: Map<string, any>;
    AI_MASTER_WORKSPACE: string;
    SESSION_STATUS: {
        RUNNING: string;
        WAITING_INPUT: string;
        [key: string]: string;
    };
    wss: any; // WebSocket server
    localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

// Export a factory function that creates the router with dependencies
export default function createSessionsRouter(dependencies: SessionsDependencies): Router {
    const { ptySessionsMap, AI_MASTER_WORKSPACE, SESSION_STATUS, wss, localhostOnly } = dependencies;

    const router = express.Router();

    // Special prefix marker for AI Master messages
    const AI_MASTER_MESSAGE_MARKER = '[AI Master] ';

    // Track pending session requests (requestId -> sessionId mapping)
    const pendingSessionRequests = new Map<string, {
        projectPath: string;
        sessionId: string | null;
        status: string;
        createdAt: number;
        error: string | null;
    }>();

    // Cleanup old pending requests after 5 minutes
    setInterval(() => {
        const now = Date.now();
        for (const [requestId, data] of pendingSessionRequests.entries()) {
            if (now - data.createdAt > 5 * 60 * 1000) {
                pendingSessionRequests.delete(requestId);
            }
        }
    }, 60000);

    // Helper function to get active sessions info
    function getActiveSessions(): Array<{
        key: string;
        projectPath: any;
        sessionId: any;
        status: any;
        lastActivity: any;
        exitCode: any;
    }> {
        const sessions = [];
        for (const [key, session] of ptySessionsMap) {
            sessions.push({
                key,
                projectPath: session.projectPath,
                sessionId: session.sessionId,
                status: session.status,
                lastActivity: session.lastActivity,
                exitCode: session.exitCode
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
            const hookScriptPath = path.join(path.dirname(new URL(import.meta.url).pathname), '../../../hooks/ai-master-permission.py');

            // Create or update settings.local.json (not committed to git)
            const settingsFile = path.join(claudeDir, 'settings.local.json');

            let settings = {};
            try {
                const content = await fsPromises.readFile(settingsFile, 'utf8');
                settings = JSON.parse(content);
            } catch {
                // File doesn't exist or invalid JSON, start fresh
            }

            // Configure hooks
            settings.hooks = {
                PermissionRequest: [
                    {
                        matcher: "*",
                        hooks: [
                            {
                                type: "command",
                                command: `AI_MASTER_WORKSPACE="${AI_MASTER_WORKSPACE}" python3 "${hookScriptPath}"`,
                                timeout: 60
                            }
                        ]
                    }
                ]
            };

            await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');

            // Create marker file for hook script to find workspace
            const markerFile = path.join(claudeDir, '.ai-master-workspace');
            await fsPromises.writeFile(markerFile, AI_MASTER_WORKSPACE, 'utf8');

            console.log('[OK] Permission hook configured for:', projectPath);
            return true;
        } catch (error) {
            console.error('[WARN] Failed to setup permission hook:', error.message);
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
        const sdkSessions = getActiveClaudeSDKSessions().map(session => ({
            key: `sdk_${session.sessionId}`,
            projectPath: session.projectPath,
            sessionId: session.sessionId,
            status: session.status,
            lastActivity: session.startTime,
            source: 'sdk'
        }));
        res.json([...ptySessions, ...sdkSessions]);
    });

    // Create a session and send initial message
    router.post('/sessions/create', localhostOnly, express.json(), async (req: Request, res: Response) => {
        const { projectPath, message, sessionId, model, permissionPolicy, enablePermissionHook } = req.body;

        console.log('[MCP Internal] Create session request:', { projectPath, message: message?.substring(0, 50), sessionId, model, permissionMode: permissionPolicy?.mode, enablePermissionHook });

        if (!projectPath || !message) {
            return res.status(400).json({ error: 'projectPath and message are required' });
        }

        try {
            // Setup permission hook if requested
            if (enablePermissionHook) {
                await setupPermissionHook(projectPath);
            }

            // Generate a request ID for tracking
            const requestId = `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

            // Store pending request
            pendingSessionRequests.set(requestId, {
                projectPath,
                sessionId: null,
                status: 'starting',
                createdAt: Date.now(),
                error: null
            });

            // Shared state for capturing session ID
            let capturedSessionId = sessionId || null;

            // Get WebSocket server from app.locals
            const wsServer = req.app.locals.wss;

            // Broadcast a message to all connected WebSocket clients
            const broadcastToClients = (data: any): void => {
                const message = JSON.stringify(data);
                if (wsServer && wsServer.clients) {
                    wsServer.clients.forEach((client: any) => {
                        if (client.readyState === 1) { // WebSocket.OPEN
                            client.send(message);
                        }
                    });
                }
            };

            const minimalWriter = {
                send: (data: any): void => {
                    // Capture session ID from session-created event
                    if (data.type === 'session-created' && data.sessionId) {
                        console.log('[MCP Internal] Session created:', data.sessionId);
                        capturedSessionId = data.sessionId;
                        // Update pending request with real sessionId
                        const pending = pendingSessionRequests.get(requestId);
                        if (pending) {
                            pending.sessionId = data.sessionId;
                            pending.status = 'running';
                        }
                    }
                    // Log errors
                    if (data.type === 'claude-error' || data.type === 'error') {
                        console.error('[MCP Internal] Error from query:', data.error);
                        const pending = pendingSessionRequests.get(requestId);
                        if (pending) {
                            pending.error = data.error;
                            pending.status = 'error';
                        }
                    }
                    // Track when we get responses
                    if (data.type === 'claude-response') {
                        // Also try to get sessionId from response
                        if (data.sessionId && !capturedSessionId) {
                            capturedSessionId = data.sessionId;
                            const pending = pendingSessionRequests.get(requestId);
                            if (pending) {
                                pending.sessionId = data.sessionId;
                                pending.status = 'running';
                            }
                        }
                    }
                    // Track completion
                    if (data.type === 'claude-complete') {
                        const pending = pendingSessionRequests.get(requestId);
                        if (pending) {
                            pending.status = 'completed';
                        }
                    }

                    // Broadcast important messages to all WebSocket clients
                    const broadcastTypes = [
                        'claude-permission-request',
                        'claude-permission-cancelled',
                        'claude-permission-auto-allowed',
                        'claude-permission-auto-denied',
                        'claude-permission-timeout-fallback',
                        'session-created',
                        'claude-response',
                        'claude-complete',
                        'claude-error'
                    ];
                    if (broadcastTypes.includes(data.type)) {
                        broadcastToClients(data);
                    }
                },
                setSessionId: (id: string): void => {
                    console.log('[MCP Internal] setSessionId called:', id);
                    capturedSessionId = id;
                    const pending = pendingSessionRequests.get(requestId);
                    if (pending) {
                        pending.sessionId = id;
                        pending.status = 'running';
                    }
                    // Persist session metadata to database for later retrieval
                    try {
                        sessionMetadataDb.saveSessionMetadata(id, projectPath, {
                            permissionPolicy: permissionPolicy || { mode: 'manual' },
                            model: model
                        });
                        console.log('[MCP Internal] Saved session metadata to database:', id);
                    } catch (dbErr) {
                        console.error('[MCP Internal] Failed to save session metadata:', (dbErr as Error).message);
                    }
                },
                getSessionId: (): string | null => capturedSessionId
            };

            // Build options
            const options = {
                cwd: projectPath,
                projectPath: projectPath,
                sessionId: sessionId,
                resume: !!sessionId,
                model: model,
                permissionPolicy: permissionPolicy || { mode: 'manual' },
                enablePermissionHook: enablePermissionHook || false,
                toolsSettings: {
                    allowedTools: [],
                    disallowedTools: [],
                    skipPermissions: false
                }
            };

            console.log('[MCP Internal] Calling queryClaudeSDK with options:', { cwd: options.cwd, sessionId: options.sessionId, model: options.model, permissionMode: options.permissionPolicy?.mode, enablePermissionHook: options.enablePermissionHook });

            // Add AI Master marker to the initial message
            const markedMessage = AI_MASTER_MESSAGE_MARKER + message;
            console.log('[MCP Internal] Sending AI Master initial message:', markedMessage.substring(0, 100) + '...');

            // Start the query in the background (don't await completion)
            queryClaudeSDK(markedMessage, options, minimalWriter)
                .then(() => {
                    console.log('[MCP Internal] Query completed');
                    const pending = pendingSessionRequests.get(requestId);
                    if (pending) {
                        pending.status = 'completed';
                    }
                })
                .catch(err => {
                    console.error('[MCP Internal] Query error:', err);
                    const pending = pendingSessionRequests.get(requestId);
                    if (pending) {
                        pending.error = err.message;
                        pending.status = 'error';
                    }
                });

            // Return immediately with requestId
            res.json({
                success: true,
                requestId: requestId,
                sessionId: sessionId || null,
                projectPath: projectPath,
                message: 'Session creation started. Use requestId to track or poll get_active_sessions.',
                status: 'starting'
            });
        } catch (error) {
            console.error('[MCP Internal] Create session error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Get session info by request ID
    router.get('/sessions/request/:requestId', localhostOnly, (req: Request, res: Response) => {
        const { requestId } = req.params;
        const pending = pendingSessionRequests.get(requestId);

        if (!pending) {
            return res.status(404).json({ error: 'Request not found or expired' });
        }

        res.json({
            requestId,
            sessionId: pending.sessionId,
            projectPath: pending.projectPath,
            status: pending.status,
            error: pending.error,
            createdAt: pending.createdAt
        });
    });

    // Send message to existing session
    router.post('/sessions/:sessionId/message', localhostOnly, express.json(), async (req: Request, res: Response) => {
        const { sessionId } = req.params;
        const { projectPath, message, permissionMode } = req.body;

        if (!projectPath || !message) {
            return res.status(400).json({ error: 'projectPath and message are required' });
        }

        try {
            // Create a minimal writer
            const minimalWriter = {
                send: (data) => {
                    if (data.type === 'error') {
                        console.error('[MCP Internal] Error:', data.error);
                    }
                },
                setSessionId: () => {},
                getSessionId: () => sessionId
            };

            // Determine permissionPolicy
            let permissionPolicy = null;
            if (permissionMode) {
                permissionPolicy = { mode: permissionMode };
                console.log('[MCP Internal] Using explicit permissionMode:', permissionMode);
            } else {
                // First try to get from activeSessions (in-memory)
                permissionPolicy = getSessionPermissionPolicy(sessionId);
                console.log('[MCP Internal] Retrieved stored permissionPolicy from memory for session:', sessionId, permissionPolicy);

                // If not found in memory, fall back to database
                if (!permissionPolicy) {
                    try {
                        permissionPolicy = sessionMetadataDb.getPermissionPolicy(sessionId);
                        console.log('[MCP Internal] Retrieved permissionPolicy from database for session:', sessionId, permissionPolicy);
                    } catch (dbErr) {
                        console.error('[MCP Internal] Failed to retrieve permissionPolicy from database:', dbErr.message);
                    }
                }
            }

            // Build options for resuming session
            const options = {
                cwd: projectPath,
                projectPath: projectPath,
                sessionId: sessionId,
                resume: true,
                permissionPolicy: permissionPolicy
            };

            // Add AI Master marker to the message
            const markedMessage = AI_MASTER_MESSAGE_MARKER + message;
            console.log('[MCP Internal] Sending AI Master message:', markedMessage.substring(0, 100) + '...');

            // Start the query in the background
            queryClaudeSDK(markedMessage, options, minimalWriter)
                .catch(err => console.error('[MCP Internal] Query error:', err));

            res.json({
                success: true,
                sessionId: sessionId,
                message: 'Message sent'
            });
        } catch (error) {
            console.error('[MCP Internal] Send message error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Set session summary
    router.post('/sessions/:sessionId/summary', localhostOnly, express.json(), (req: Request, res: Response) => {
        const { sessionId } = req.params;
        const { summary } = req.body;

        if (!summary) {
            return res.status(400).json({ error: 'summary is required' });
        }

        console.log('[Session Summary] Setting summary for session:', sessionId);

        const success = setSessionSummary(sessionId, summary);
        if (success) {
            res.json({ success: true, message: 'Summary set' });
        } else {
            res.status(404).json({ error: 'Session not found' });
        }
    });

    // Abort a session
    router.post('/sessions/:sessionId/abort', localhostOnly, async (req: Request, res: Response) => {
        const { sessionId } = req.params;

        try {
            const success = abortClaudeSDKSession(sessionId);
            res.json({
                success: success,
                sessionId: sessionId,
                message: success ? 'Session aborted' : 'Session not found or already completed'
            });
        } catch (error) {
            console.error('[MCP Internal] Abort session error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    return router;
}