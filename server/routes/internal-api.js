import express from 'express';
import { WebSocket } from 'ws';
import path from 'path';
import { promises as fsPromises } from 'fs';
import { getProjects, getSessions, getSessionMessages, deleteSession, deleteProject, addProjectManually } from '../projects.js';
import { queryClaudeSDK, abortClaudeSDKSession, getActiveClaudeSDKSessions, resolveToolApproval, setSessionSummary, getSessionPermissionPolicy } from '../claude-sdk.js';
import { masterMessagesDb, orchestrationTasksDb, sessionMetadataDb } from '../database/db.js';

// Export a factory function that creates the router with dependencies
export default function createInternalApiRouter(dependencies) {
    const { ptySessionsMap, AI_MASTER_WORKSPACE, SESSION_STATUS, wss } = dependencies;

    const router = express.Router();

    // Special prefix marker for AI Master messages
    const AI_MASTER_MESSAGE_MARKER = '[AI Master] ';

    // Helper function to check if request is from localhost
    const isLocalhost = (req) => {
        const ip = req.ip || req.connection.remoteAddress;
        return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    };

    // Middleware to ensure requests are from localhost only
    const localhostOnly = (req, res, next) => {
        if (isLocalhost(req)) {
            return next();
        }
        return res.status(403).json({ error: 'Internal API - localhost only' });
    };

    // Track pending session requests (requestId -> sessionId mapping)
    const pendingSessionRequests = new Map();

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
    function getActiveSessions() {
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
    async function setupPermissionHook(projectPath) {
        try {
            const claudeDir = path.join(projectPath, '.claude');
            await fsPromises.mkdir(claudeDir, { recursive: true });

            // Path to the hook script
            const hookScriptPath = path.join(path.dirname(new URL(import.meta.url).pathname), '../../hooks/ai-master-permission.py');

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
// Project Management Routes
// ============================================================================

// List all projects
router.get('/projects', localhostOnly, async (req, res) => {
    try {
        const projects = await getProjects();
        res.json(projects);
    } catch (error) {
        console.error('Error fetching projects:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get sessions for a project
router.get('/projects/:projectName/sessions', localhostOnly, async (req, res) => {
    try {
        const { projectName } = req.params;
        const limit = parseInt(req.query.limit) || 20;
        const offset = parseInt(req.query.offset) || 0;
        const sessions = await getSessions(projectName, limit, offset);
        res.json(sessions);
    } catch (error) {
        console.error('Error fetching sessions:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get session messages
router.get('/projects/:projectName/sessions/:sessionId/messages', localhostOnly, async (req, res) => {
    try {
        const { projectName, sessionId } = req.params;
        const limit = parseInt(req.query.limit) || null;
        const offset = parseInt(req.query.offset) || 0;
        const messages = await getSessionMessages(projectName, sessionId, limit, offset);
        res.json(messages);
    } catch (error) {
        console.error('Error fetching messages:', error);
        res.status(500).json({ error: error.message });
    }
});

// Delete a session
router.delete('/projects/:projectName/sessions/:sessionId', localhostOnly, async (req, res) => {
    const { projectName, sessionId } = req.params;

    try {
        await deleteSession(projectName, sessionId);
        res.json({
            success: true,
            projectName,
            sessionId,
            message: 'Session deleted successfully'
        });
    } catch (error) {
        console.error('[MCP Internal] Delete session error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Delete a project
router.delete('/projects/:projectName', localhostOnly, async (req, res) => {
    const { projectName } = req.params;
    const force = req.query.force === 'true';

    try {
        await deleteProject(projectName, force);
        res.json({
            success: true,
            projectName,
            message: 'Project deleted successfully'
        });
    } catch (error) {
        console.error('[MCP Internal] Delete project error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Add a project
router.post('/projects/add', localhostOnly, express.json(), async (req, res) => {
    const { path: projectPath, displayName } = req.body;

    if (!projectPath) {
        return res.status(400).json({ error: 'Project path is required' });
    }

    try {
        const project = await addProjectManually(projectPath.trim(), displayName);
        res.json({
            success: true,
            projectName: project.name,
            displayName: project.displayName,
            path: project.fullPath || projectPath,
            message: 'Project added successfully'
        });
    } catch (error) {
        console.error('[MCP Internal] Add project error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================================================
// Session Management Routes
// ============================================================================

// Get active sessions
router.get('/active-sessions', localhostOnly, (req, res) => {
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
router.post('/sessions/create', localhostOnly, express.json(), async (req, res) => {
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
        const wss = req.app.locals.wss;

        // Broadcast a message to all connected WebSocket clients
        const broadcastToClients = (data) => {
            const message = JSON.stringify(data);
            if (wss && wss.clients) {
                wss.clients.forEach(client => {
                    if (client.readyState === 1) { // WebSocket.OPEN
                        client.send(message);
                    }
                });
            }
        };

        const minimalWriter = {
            send: (data) => {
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
            setSessionId: (id) => {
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
                    console.error('[MCP Internal] Failed to save session metadata:', dbErr.message);
                }
            },
            getSessionId: () => capturedSessionId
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
        res.status(500).json({ error: error.message });
    }
});

// Get session info by request ID
router.get('/sessions/request/:requestId', localhostOnly, (req, res) => {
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
router.post('/sessions/:sessionId/message', localhostOnly, express.json(), async (req, res) => {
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
        res.status(500).json({ error: error.message });
    }
});

// Set session summary
router.post('/sessions/:sessionId/summary', localhostOnly, express.json(), (req, res) => {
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
router.post('/sessions/:sessionId/abort', localhostOnly, async (req, res) => {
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
        res.status(500).json({ error: error.message });
    }
});

// ============================================================================
// Master Messages API - Cross-session coordination
// ============================================================================

// Create a message to AI Master
router.post('/master/messages', localhostOnly, express.json(), async (req, res) => {
    const { fromSessionId, fromProjectPath, type, summary, priority, details, suggestedTarget } = req.body;

    console.log('[Master Messages] Create message:', { fromSessionId, fromProjectPath, type, summary, priority });

    if (!fromSessionId || !fromProjectPath || !type || !summary) {
        return res.status(400).json({ error: 'fromSessionId, fromProjectPath, type, and summary are required' });
    }

    try {
        const result = masterMessagesDb.createMessage(fromSessionId, fromProjectPath, type, summary, {
            priority,
            details,
            suggestedTarget
        });

        res.json({
            success: true,
            messageId: result.id,
            message: 'Message sent to AI Master queue'
        });
    } catch (error) {
        console.error('[Master Messages] Create error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get pending messages
router.get('/master/messages/pending', localhostOnly, (req, res) => {
    const { limit, priority, type } = req.query;

    try {
        const messages = masterMessagesDb.getPendingMessages({
            limit: limit ? parseInt(limit) : 50,
            priority,
            type
        });

        res.json({
            success: true,
            count: messages.length,
            messages
        });
    } catch (error) {
        console.error('[Master Messages] Get pending error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get message statistics
router.get('/master/messages/stats', localhostOnly, (req, res) => {
    try {
        const stats = masterMessagesDb.getStats();
        res.json({ success: true, stats });
    } catch (error) {
        console.error('[Master Messages] Stats error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get recent messages
router.get('/master/messages/recent', localhostOnly, (req, res) => {
    const { limit } = req.query;

    try {
        const messages = masterMessagesDb.getRecentMessages(limit ? parseInt(limit) : 100);
        res.json({
            success: true,
            count: messages.length,
            messages
        });
    } catch (error) {
        console.error('[Master Messages] Recent error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get message by ID
router.get('/master/messages/:messageId', localhostOnly, (req, res) => {
    const { messageId } = req.params;

    try {
        const message = masterMessagesDb.getMessage(parseInt(messageId));
        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        res.json({ success: true, message });
    } catch (error) {
        console.error('[Master Messages] Get message error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Update message status
router.patch('/master/messages/:messageId', localhostOnly, express.json(), (req, res) => {
    const { messageId } = req.params;
    const { status, handledBy, response } = req.body;

    console.log('[Master Messages] Update message:', { messageId, status, handledBy });

    if (!status || !handledBy) {
        return res.status(400).json({ error: 'status and handledBy are required' });
    }

    try {
        let success = false;
        const id = parseInt(messageId);

        switch (status) {
            case 'processing':
                success = masterMessagesDb.markProcessing(id, handledBy);
                break;
            case 'handled':
                success = masterMessagesDb.markHandled(id, handledBy, response);
                break;
            case 'dismissed':
                success = masterMessagesDb.dismissMessage(id, handledBy, response);
                break;
            default:
                return res.status(400).json({ error: 'Invalid status. Must be processing, handled, or dismissed' });
        }

        if (!success) {
            return res.status(404).json({ error: 'Message not found or already processed' });
        }

        res.json({ success: true, message: `Message marked as ${status}` });
    } catch (error) {
        console.error('[Master Messages] Update error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================================================
// AI Master Communication Routes
// ============================================================================

// Send message to AI Master (finds or creates session)
router.post('/ai-master/send', localhostOnly, express.json(), async (req, res) => {
    const { fromSessionId, fromProjectPath, message, createIfNotExists = true } = req.body;

    if (!fromSessionId || !message) {
        return res.status(400).json({ error: 'fromSessionId and message are required' });
    }

    console.log('[AI Master Send] Request from session:', fromSessionId);

    try {
        // Find active AI Master session
        let aiMasterSession = null;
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
                send: (data) => {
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
                send: (data) => {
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
        res.status(500).json({ error: error.message });
    }
});

// ============================================================================
// Orchestration Tasks API
// ============================================================================

// Create orchestration task
router.post('/orchestration/tasks', localhostOnly, express.json(), (req, res) => {
    const { id, title, description, parentId, priority, phase, dependsOn, assignedProjectPath } = req.body;

    if (!id || !title) {
        return res.status(400).json({ error: 'id and title are required' });
    }

    console.log('[Orchestration] Creating task:', { id, title, phase });

    try {
        const result = orchestrationTasksDb.createTask(id, title, {
            parentId,
            description,
            priority,
            phase,
            dependsOn,
            assignedProjectPath
        });
        res.status(201).json({ success: true, task: result });
    } catch (error) {
        console.error('[Orchestration] Create task error:', error);
        res.status(500).json({ error: error.message });
    }
});

// List orchestration tasks
router.get('/orchestration/tasks', localhostOnly, (req, res) => {
    const { parentId, status, phase, topLevelOnly } = req.query;

    try {
        const tasks = orchestrationTasksDb.listTasks({
            parentId,
            status,
            phase: phase ? parseInt(phase) : null,
            topLevelOnly: topLevelOnly === 'true'
        });
        res.json({ success: true, tasks });
    } catch (error) {
        console.error('[Orchestration] List tasks error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get ready tasks
router.get('/orchestration/tasks/ready', localhostOnly, (req, res) => {
    const { phase } = req.query;

    try {
        const tasks = orchestrationTasksDb.getReadyTasks(phase ? parseInt(phase) : null);
        res.json({ success: true, tasks });
    } catch (error) {
        console.error('[Orchestration] Get ready tasks error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get orchestration stats
router.get('/orchestration/stats', localhostOnly, (req, res) => {
    try {
        const stats = orchestrationTasksDb.getStats();
        res.json({ success: true, stats });
    } catch (error) {
        console.error('[Orchestration] Stats error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get task by ID
router.get('/orchestration/tasks/:taskId', localhostOnly, (req, res) => {
    const { taskId } = req.params;

    try {
        const task = orchestrationTasksDb.getTask(taskId);
        if (!task) {
            return res.status(404).json({ error: 'Task not found' });
        }
        res.json({ success: true, task });
    } catch (error) {
        console.error('[Orchestration] Get task error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Update task status
router.put('/orchestration/tasks/:taskId', localhostOnly, express.json(), (req, res) => {
    const { taskId } = req.params;
    const { status, sessionId, result, error } = req.body;

    if (!status) {
        return res.status(400).json({ error: 'status is required' });
    }

    console.log('[Orchestration] Updating task:', { taskId, status });

    try {
        const success = orchestrationTasksDb.updateTaskStatus(taskId, status, {
            sessionId,
            result,
            error
        });

        if (!success) {
            return res.status(404).json({ error: 'Task not found' });
        }

        res.json({ success: true, message: `Task updated to ${status}` });
    } catch (err) {
        console.error('[Orchestration] Update task error:', err);
        res.status(500).json({ error: err.message });
    }
});

// Delete task
router.delete('/orchestration/tasks/:taskId', localhostOnly, (req, res) => {
    const { taskId } = req.params;

    try {
        const deleted = orchestrationTasksDb.deleteTask(taskId);
        res.json({ success: true, deleted });
    } catch (error) {
        console.error('[Orchestration] Delete task error:', error);
        res.status(500).json({ error: error.message });
    }
    });

    return router;
}