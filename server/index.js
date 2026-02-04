#!/usr/bin/env node
// Load environment variables from .env file
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ANSI color codes for terminal output
const colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    cyan: '\x1b[36m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    dim: '\x1b[2m',
};

const c = {
    info: (text) => `${colors.cyan}${text}${colors.reset}`,
    ok: (text) => `${colors.green}${text}${colors.reset}`,
    warn: (text) => `${colors.yellow}${text}${colors.reset}`,
    tip: (text) => `${colors.blue}${text}${colors.reset}`,
    bright: (text) => `${colors.bright}${text}${colors.reset}`,
    dim: (text) => `${colors.dim}${text}${colors.reset}`,
};

// Special prefix marker for AI Master messages
// This marker is used by the frontend to distinguish AI Master messages from user messages
// Format: [AI Master] at the start of the message - this is visible but clearly indicates the source
const AI_MASTER_MESSAGE_MARKER = '[AI Master] ';

try {
    const envPath = path.join(__dirname, '../.env');
    const envFile = fs.readFileSync(envPath, 'utf8');
    envFile.split('\n').forEach(line => {
        const trimmedLine = line.trim();
        if (trimmedLine && !trimmedLine.startsWith('#')) {
            const [key, ...valueParts] = trimmedLine.split('=');
            if (key && valueParts.length > 0 && !process.env[key]) {
                process.env[key] = valueParts.join('=').trim();
            }
        }
    });
} catch (e) {
    console.log('No .env file found or error reading it:', e.message);
}

console.log('PORT from env:', process.env.PORT);

import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import os from 'os';
import http from 'http';
import net from 'net';
import cors from 'cors';
import { promises as fsPromises } from 'fs';
import { spawn } from 'child_process';
import pty from 'node-pty';
import fetch from 'node-fetch';
import mime from 'mime-types';

import { getProjects, getSessions, getSessionMessages, renameProject, deleteSession, deleteAllSessions, deleteProject, addProjectManually, extractProjectDirectory, clearProjectDirectoryCache } from './projects.js';
import { queryClaudeSDK, abortClaudeSDKSession, isClaudeSDKSessionActive, getActiveClaudeSDKSessions, resolveToolApproval, acknowledgeSessionCompletion, closeAllPersistentQueries, setSessionSummary, getSessionPermissionPolicy } from './claude-sdk.js';
import { spawnCursor, abortCursorSession, isCursorSessionActive, getActiveCursorSessions } from './cursor-cli.js';
import { queryCodex, abortCodexSession, isCodexSessionActive, getActiveCodexSessions } from './openai-codex.js';
import gitRoutes from './routes/git.js';
import authRoutes from './routes/auth.js';
import mcpRoutes from './routes/mcp.js';
import cursorRoutes from './routes/cursor.js';
import taskmasterRoutes from './routes/taskmaster.js';
import mcpUtilsRoutes from './routes/mcp-utils.js';
import commandsRoutes from './routes/commands.js';
import settingsRoutes from './routes/settings.js';
import agentRoutes from './routes/agent.js';
import projectsRoutes, { WORKSPACES_ROOT, validateWorkspacePath } from './routes/projects.js';
import cliAuthRoutes from './routes/cli-auth.js';
import userRoutes from './routes/user.js';
import codexRoutes from './routes/codex.js';
import searchRoutes from './routes/search.js';
import indexer from './services/indexer.js';
import { initializeDatabase, masterMessagesDb, orchestrationTasksDb, sessionMetadataDb } from './database/db.js';
import { validateApiKey, authenticateToken, authenticateWebSocket } from './middleware/auth.js';

// File system watcher for projects folder
let projectsWatcher = null;
const connectedClients = new Set();
let isGetProjectsRunning = false; // Flag to prevent reentrant calls

// Broadcast progress to all connected WebSocket clients
function broadcastProgress(progress) {
    const message = JSON.stringify({
        type: 'loading_progress',
        ...progress
    });
    connectedClients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
}

// Setup file system watcher for Claude projects folder using chokidar
async function setupProjectsWatcher() {
    const chokidar = (await import('chokidar')).default;
    const claudeProjectsPath = path.join(os.homedir(), '.claude', 'projects');

    if (projectsWatcher) {
        projectsWatcher.close();
    }

    try {
        // Initialize chokidar watcher with optimized settings
        projectsWatcher = chokidar.watch(claudeProjectsPath, {
            ignored: [
                '**/node_modules/**',
                '**/.git/**',
                '**/dist/**',
                '**/build/**',
                '**/*.tmp',
                '**/*.swp',
                '**/.DS_Store'
            ],
            persistent: true,
            ignoreInitial: true, // Don't fire events for existing files on startup
            followSymlinks: false,
            depth: 10, // Reasonable depth limit
            awaitWriteFinish: {
                stabilityThreshold: 100, // Wait 100ms for file to stabilize
                pollInterval: 50
            }
        });

        // Debounce function to prevent excessive notifications
        let debounceTimer;
        const debouncedUpdate = async (eventType, filePath) => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(async () => {
                // Prevent reentrant calls
                if (isGetProjectsRunning) {
                    return;
                }

                try {
                    isGetProjectsRunning = true;

                    // Clear project directory cache when files change
                    clearProjectDirectoryCache();

                    // Get updated projects list
                    const updatedProjects = await getProjects(broadcastProgress);

                    // Notify all connected clients about the project changes
                    const updateMessage = JSON.stringify({
                        type: 'projects_updated',
                        projects: updatedProjects,
                        timestamp: new Date().toISOString(),
                        changeType: eventType,
                        changedFile: path.relative(claudeProjectsPath, filePath)
                    });

                    connectedClients.forEach(client => {
                        if (client.readyState === WebSocket.OPEN) {
                            client.send(updateMessage);
                        }
                    });

                } catch (error) {
                    console.error('[ERROR] Error handling project changes:', error);
                } finally {
                    isGetProjectsRunning = false;
                }
            }, 300); // 300ms debounce (slightly faster than before)
        };

        // Set up event listeners
        projectsWatcher
            .on('add', (filePath) => debouncedUpdate('add', filePath))
            .on('change', (filePath) => debouncedUpdate('change', filePath))
            .on('unlink', (filePath) => debouncedUpdate('unlink', filePath))
            .on('addDir', (dirPath) => debouncedUpdate('addDir', dirPath))
            .on('unlinkDir', (dirPath) => debouncedUpdate('unlinkDir', dirPath))
            .on('error', (error) => {
                console.error('[ERROR] Chokidar watcher error:', error);
            })
            .on('ready', () => {
            });

    } catch (error) {
        console.error('[ERROR] Failed to setup projects watcher:', error);
    }
}

// Port configuration
const PORT_RETRY_RANGE = 100;
const initialPort = parseInt(process.env.PORT) || 3001;

/**
 * Check if a port is available
 */
function isPortAvailable(port) {
    return new Promise((resolve) => {
        const tester = net.createServer()
            .once('error', () => resolve(false))
            .once('listening', () => {
                tester.close();
                resolve(true);
            })
            .listen(port, '0.0.0.0');
    });
}

/**
 * Find an available port starting from the given port
 */
async function findAvailablePort(startPort) {
    for (let port = startPort; port < startPort + PORT_RETRY_RANGE; port++) {
        if (await isPortAvailable(port)) {
            return port;
        }
        console.log(`${c.warn('[WARN]')} Port ${port} in use, trying ${port + 1}...`);
    }
    throw new Error(`No available port found in range ${startPort}-${startPort + PORT_RETRY_RANGE}`);
}

// Find available port before creating server (top-level await)
const PORT = await findAvailablePort(initialPort);
if (PORT !== initialPort) {
    console.log(`${c.info('[INFO]')} Using port ${PORT} (initial port ${initialPort} was unavailable)`);
}

const app = express();
const server = http.createServer(app);

const ptySessionsMap = new Map();
const PTY_SESSION_TIMEOUT = 30 * 60 * 1000;

// Session status constants
const SESSION_STATUS = {
    RUNNING: 'running',      // Task is actively running
    WAITING_INPUT: 'waiting_input',  // Waiting for user input
    COMPLETED: 'completed',  // Task completed successfully
    FAILED: 'failed',        // Task failed
    IDLE: 'idle'             // Session exists but idle
};

// Helper function to detect session status from output
function detectSessionStatus(output, currentStatus) {
    // Check for waiting input patterns (Claude Code prompts)
    const waitingPatterns = [
        /❯\s*$/,                    // Claude prompt
        />\s*$/,                    // Generic prompt
        /\[Y\/n\]/i,               // Yes/No confirmation
        /\[y\/N\]/i,               // No/Yes confirmation
        /\(yes\/no\)/i,            // yes/no prompt
        /Allow\?/i,                // Permission prompt
        /Continue\?/i,             // Continue prompt
        /Proceed\?/i,              // Proceed prompt
        /Press Enter/i,            // Press enter prompt
        /waiting for input/i       // Explicit waiting
    ];

    // Check for running patterns
    const runningPatterns = [
        /⠋|⠙|⠹|⠸|⠼|⠴|⠦|⠧|⠇|⠏/,  // Spinner characters
        /Thinking/i,
        /Processing/i,
        /Executing/i,
        /Reading|Writing|Searching/i,
        /\.\.\./                   // Ellipsis indicating progress
    ];

    // Check waiting patterns first (higher priority)
    for (const pattern of waitingPatterns) {
        if (pattern.test(output)) {
            return SESSION_STATUS.WAITING_INPUT;
        }
    }

    // Check running patterns
    for (const pattern of runningPatterns) {
        if (pattern.test(output)) {
            return SESSION_STATUS.RUNNING;
        }
    }

    // Default to current status or idle
    return currentStatus || SESSION_STATUS.IDLE;
}

// Get active sessions info for API/broadcast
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

// Broadcast session status to all connected WebSocket clients
function broadcastSessionStatus() {
    const sessions = getActiveSessions();
    const message = JSON.stringify({
        type: 'session_status',
        sessions
    });

    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
}

// Single WebSocket server that handles both paths
const wss = new WebSocketServer({
    server,
    verifyClient: (info) => {
        console.log('WebSocket connection attempt to:', info.req.url);

        // Platform mode: always allow connection
        if (process.env.VITE_IS_PLATFORM === 'true') {
            const user = authenticateWebSocket(null); // Will return first user
            if (!user) {
                console.log('[WARN] Platform mode: No user found in database');
                return false;
            }
            info.req.user = user;
            console.log('[OK] Platform mode WebSocket authenticated for user:', user.username);
            return true;
        }

        // Normal mode: verify token
        // Extract token from query parameters or headers
        const url = new URL(info.req.url, 'http://localhost');
        const token = url.searchParams.get('token') ||
            info.req.headers.authorization?.split(' ')[1];

        // Verify token
        const user = authenticateWebSocket(token);
        if (!user) {
            console.log('[WARN] WebSocket authentication failed');
            return false;
        }

        // Store user info in the request for later use
        info.req.user = user;
        console.log('[OK] WebSocket authenticated for user:', user.username);
        return true;
    }
});

// Make WebSocket server available to routes
app.locals.wss = wss;

app.use(cors());
app.use(express.json({
  limit: '50mb',
  type: (req) => {
    // Skip multipart/form-data requests (for file uploads like images)
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      return false;
    }
    return contentType.includes('json');
  }
}));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Public health check endpoint (no authentication required)
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// Internal MCP API Routes (localhost only, no auth required)
// These endpoints are for local MCP servers like AI Master
// IMPORTANT: Must be defined BEFORE validateApiKey middleware
const isLocalhost = (req) => {
    const ip = req.ip || req.connection.remoteAddress;
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
};

const localhostOnly = (req, res, next) => {
    if (isLocalhost(req)) {
        return next();
    }
    return res.status(403).json({ error: 'Internal API - localhost only' });
};

// Internal: List all projects (for MCP)
app.get('/api/internal/projects', localhostOnly, async (req, res) => {
    try {
        const projects = await getProjects();
        res.json(projects);
    } catch (error) {
        console.error('Error fetching projects:', error);
        res.status(500).json({ error: error.message });
    }
});

// Internal: Get sessions for a project (for MCP)
app.get('/api/internal/projects/:projectName/sessions', localhostOnly, async (req, res) => {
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

// Internal: Get session messages (for MCP)
app.get('/api/internal/projects/:projectName/sessions/:sessionId/messages', localhostOnly, async (req, res) => {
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

// Internal: Get active sessions (for MCP)
app.get('/api/internal/active-sessions', localhostOnly, (req, res) => {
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

// Internal: Create a session and send initial message (for MCP)
// This is a true fire-and-forget endpoint - returns immediately with a requestId
app.post('/api/internal/sessions/create', localhostOnly, express.json(), async (req, res) => {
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

        // Broadcast a message to all connected WebSocket clients
        const broadcastToClients = (data) => {
            const message = JSON.stringify(data);
            wss.clients.forEach(client => {
                if (client.readyState === WebSocket.OPEN) {
                    client.send(message);
                }
            });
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
                // Log errors (claude-error is the actual type from SDK)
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
                // Persist session metadata to database for later retrieval (e.g., in send_message)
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

        // Add AI Master marker to the initial message so frontend can identify the sender
        // This marker is defined at line 916 and stripped by frontend for display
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

        // Return immediately with requestId - don't wait for sessionId
        // AI Master can use get_session_by_request or get_active_sessions to find the session
        res.json({
            success: true,
            requestId: requestId,
            sessionId: sessionId || null,  // Only set if resuming existing session
            projectPath: projectPath,
            message: 'Session creation started. Use requestId to track or poll get_active_sessions.',
            status: 'starting'
        });
    } catch (error) {
        console.error('[MCP Internal] Create session error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Internal: Get session info by request ID
app.get('/api/internal/sessions/request/:requestId', localhostOnly, (req, res) => {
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

// ============================================================================
// Master Messages API - Cross-session coordination
// ============================================================================

// Internal: Create a message to AI Master (for child sessions to report issues)
app.post('/api/internal/master/messages', localhostOnly, express.json(), async (req, res) => {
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

// Internal: Get pending messages (for AI Master to poll)
app.get('/api/internal/master/messages/pending', localhostOnly, (req, res) => {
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

// Internal: Get message statistics (must be before :messageId route)
app.get('/api/internal/master/messages/stats', localhostOnly, (req, res) => {
    try {
        const stats = masterMessagesDb.getStats();
        res.json({ success: true, stats });
    } catch (error) {
        console.error('[Master Messages] Stats error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Internal: Get recent messages (for history/audit, must be before :messageId route)
app.get('/api/internal/master/messages/recent', localhostOnly, (req, res) => {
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

// Internal: Get message by ID
app.get('/api/internal/master/messages/:messageId', localhostOnly, (req, res) => {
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

// Internal: Update message status (mark as processing/handled/dismissed)
app.patch('/api/internal/master/messages/:messageId', localhostOnly, express.json(), (req, res) => {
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

// =============================================================================
// Orchestration Tasks API (Internal - localhost only)
// =============================================================================

// Internal: Create orchestration task
app.post('/api/internal/orchestration/tasks', localhostOnly, express.json(), (req, res) => {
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

// Internal: List orchestration tasks
app.get('/api/internal/orchestration/tasks', localhostOnly, (req, res) => {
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

// Internal: Get ready tasks (pending with dependencies met)
app.get('/api/internal/orchestration/tasks/ready', localhostOnly, (req, res) => {
    const { phase } = req.query;

    try {
        const tasks = orchestrationTasksDb.getReadyTasks(phase ? parseInt(phase) : null);
        res.json({ success: true, tasks });
    } catch (error) {
        console.error('[Orchestration] Get ready tasks error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Internal: Get orchestration stats
app.get('/api/internal/orchestration/stats', localhostOnly, (req, res) => {
    try {
        const stats = orchestrationTasksDb.getStats();
        res.json({ success: true, stats });
    } catch (error) {
        console.error('[Orchestration] Stats error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Internal: Get task by ID
app.get('/api/internal/orchestration/tasks/:taskId', localhostOnly, (req, res) => {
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

// Internal: Update task status
app.put('/api/internal/orchestration/tasks/:taskId', localhostOnly, express.json(), (req, res) => {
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

// Internal: Delete task
app.delete('/api/internal/orchestration/tasks/:taskId', localhostOnly, (req, res) => {
    const { taskId } = req.params;

    try {
        const deleted = orchestrationTasksDb.deleteTask(taskId);
        res.json({ success: true, deleted });
    } catch (error) {
        console.error('[Orchestration] Delete task error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Internal: Send message to existing session (for MCP)
app.post('/api/internal/sessions/:sessionId/message', localhostOnly, express.json(), async (req, res) => {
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

        // Determine permissionPolicy: use explicit permissionMode if provided, otherwise retrieve from session
        let permissionPolicy = null;
        if (permissionMode) {
            // Explicit permission mode passed in request takes priority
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
            permissionPolicy: permissionPolicy  // Preserve permission mode across messages
        };

        // Add AI Master marker to the message so frontend can identify the sender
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

// Internal: Send message to AI Master (for child sessions to communicate directly)
// This finds an active AI Master session or creates a new one
app.post('/api/internal/ai-master/send', localhostOnly, express.json(), async (req, res) => {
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

// Internal: Set session summary (for MCP - child sessions report what they accomplished)
app.post('/api/internal/sessions/:sessionId/summary', localhostOnly, express.json(), (req, res) => {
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

// Internal: Abort a session (for MCP)
app.post('/api/internal/sessions/:sessionId/abort', localhostOnly, async (req, res) => {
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

// Internal: Delete a session (for MCP)
app.delete('/api/internal/projects/:projectName/sessions/:sessionId', localhostOnly, async (req, res) => {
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

// Internal: Delete a project (for MCP)
app.delete('/api/internal/projects/:projectName', localhostOnly, async (req, res) => {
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

// Internal: Add a project (for MCP)
app.post('/api/internal/projects/add', localhostOnly, express.json(), async (req, res) => {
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

// Optional API key validation (if configured)
app.use('/api', validateApiKey);

// Authentication routes (public)
app.use('/api/auth', authRoutes);

// Projects API Routes (protected)
app.use('/api/projects', authenticateToken, projectsRoutes);

// Git API Routes (protected)
app.use('/api/git', authenticateToken, gitRoutes);

// MCP API Routes (protected)
app.use('/api/mcp', authenticateToken, mcpRoutes);

// Cursor API Routes (protected)
app.use('/api/cursor', authenticateToken, cursorRoutes);

// TaskMaster API Routes (protected)
app.use('/api/taskmaster', authenticateToken, taskmasterRoutes);

// MCP utilities
app.use('/api/mcp-utils', authenticateToken, mcpUtilsRoutes);

// Commands API Routes (protected)
app.use('/api/commands', authenticateToken, commandsRoutes);

// Settings API Routes (protected)
app.use('/api/settings', authenticateToken, settingsRoutes);

// CLI Authentication API Routes (protected)
app.use('/api/cli', authenticateToken, cliAuthRoutes);

// User API Routes (protected)
app.use('/api/user', authenticateToken, userRoutes);

// Codex API Routes (protected)
app.use('/api/codex', authenticateToken, codexRoutes);

// Search API Routes (protected)
app.use('/api', authenticateToken, searchRoutes);

// Agent API Routes (uses API key authentication)
app.use('/api/agent', agentRoutes);

// AI Master workspace info endpoint (protected)
app.get('/api/ai-master/workspace', authenticateToken, (req, res) => {
    res.json({
        workspacePath: AI_MASTER_WORKSPACE,
        // The encoded project name that Claude Code will use
        projectName: AI_MASTER_WORKSPACE.replace(/\//g, '-').replace(/^-/, '')
    });
});

// Active sessions API endpoint (protected)
app.get('/api/active-sessions', authenticateToken, (req, res) => {
    // Get PTY sessions
    const ptySessions = getActiveSessions();

    // Get SDK sessions (Claude chat sessions)
    const sdkSessions = getActiveClaudeSDKSessions().map(session => ({
        key: `sdk_${session.sessionId}`,
        projectPath: session.projectPath,
        sessionId: session.sessionId,
        status: session.status,
        lastActivity: session.startTime,
        lastUserInput: session.lastUserInput || null,
        source: 'sdk'
    }));

    // Merge both session types
    const allSessions = [...ptySessions, ...sdkSessions];

    res.json({
        sessions: allSessions,
        statuses: SESSION_STATUS
    });
});

// Acknowledge a completed/failed session (removes it from active sessions)
// Called when user views the session after completion
app.post('/api/sessions/:sessionId/acknowledge', authenticateToken, (req, res) => {
    const { sessionId } = req.params;
    const removed = acknowledgeSessionCompletion(sessionId);
    res.json({ success: true, removed });
});

// Serve public files (like api-docs.html)
app.use(express.static(path.join(__dirname, '../public')));

// Static files served after API routes
// Add cache control: HTML files should not be cached, but assets can be cached
app.use(express.static(path.join(__dirname, '../dist'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      // Prevent HTML caching to avoid service worker issues after builds
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else if (filePath.match(/\.(js|css|woff2?|ttf|eot|svg|png|jpg|jpeg|gif|ico)$/)) {
      // Cache static assets for 1 year (they have hashed names)
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

// API Routes (protected)
// /api/config endpoint removed - no longer needed
// Frontend now uses window.location for WebSocket URLs

// System update endpoint
app.post('/api/system/update', authenticateToken, async (req, res) => {
    try {
        // Get the project root directory (parent of server directory)
        const projectRoot = path.join(__dirname, '..');

        console.log('Starting system update from directory:', projectRoot);

        // Run the update command
        const updateCommand = 'git checkout main && git pull && npm install';

        const child = spawn('sh', ['-c', updateCommand], {
            cwd: projectRoot,
            env: process.env
        });

        let output = '';
        let errorOutput = '';

        child.stdout.on('data', (data) => {
            const text = data.toString();
            output += text;
            console.log('Update output:', text);
        });

        child.stderr.on('data', (data) => {
            const text = data.toString();
            errorOutput += text;
            console.error('Update error:', text);
        });

        child.on('close', (code) => {
            if (code === 0) {
                res.json({
                    success: true,
                    output: output || 'Update completed successfully',
                    message: 'Update completed. Please restart the server to apply changes.'
                });
            } else {
                res.status(500).json({
                    success: false,
                    error: 'Update command failed',
                    output: output,
                    errorOutput: errorOutput
                });
            }
        });

        child.on('error', (error) => {
            console.error('Update process error:', error);
            res.status(500).json({
                success: false,
                error: error.message
            });
        });

    } catch (error) {
        console.error('System update error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.get('/api/projects', authenticateToken, async (req, res) => {
    try {
        const projects = await getProjects(broadcastProgress);
        res.json(projects);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/projects/:projectName/sessions', authenticateToken, async (req, res) => {
    try {
        const { limit = 5, offset = 0 } = req.query;
        const result = await getSessions(req.params.projectName, parseInt(limit), parseInt(offset));
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get messages for a specific session
app.get('/api/projects/:projectName/sessions/:sessionId/messages', authenticateToken, async (req, res) => {
    try {
        const { projectName, sessionId } = req.params;
        const { limit, offset } = req.query;
        
        // Parse limit and offset if provided
        const parsedLimit = limit ? parseInt(limit, 10) : null;
        const parsedOffset = offset ? parseInt(offset, 10) : 0;
        
        const result = await getSessionMessages(projectName, sessionId, parsedLimit, parsedOffset);
        
        // Handle both old and new response formats
        if (Array.isArray(result)) {
            // Backward compatibility: no pagination parameters were provided
            res.json({ messages: result });
        } else {
            // New format with pagination info
            res.json(result);
        }
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Rename project endpoint
app.put('/api/projects/:projectName/rename', authenticateToken, async (req, res) => {
    try {
        const { displayName } = req.body;
        await renameProject(req.params.projectName, displayName);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Delete session endpoint
app.delete('/api/projects/:projectName/sessions/:sessionId', authenticateToken, async (req, res) => {
    try {
        const { projectName, sessionId } = req.params;
        console.log(`[API] Deleting session: ${sessionId} from project: ${projectName}`);
        await deleteSession(projectName, sessionId);
        console.log(`[API] Session ${sessionId} deleted successfully`);
        res.json({ success: true });
    } catch (error) {
        console.error(`[API] Error deleting session ${req.params.sessionId}:`, error);
        res.status(500).json({ error: error.message });
    }
});

// Delete all sessions from a project endpoint
app.delete('/api/projects/:projectName/sessions', authenticateToken, async (req, res) => {
    try {
        const { projectName } = req.params;
        console.log(`[API] Deleting all sessions from project: ${projectName}`);
        await deleteAllSessions(projectName);
        console.log(`[API] All sessions deleted from project ${projectName}`);
        res.json({ success: true });
    } catch (error) {
        console.error(`[API] Error deleting all sessions from project ${req.params.projectName}:`, error);
        res.status(500).json({ error: error.message });
    }
});

// Delete project endpoint (force=true to delete with sessions)
app.delete('/api/projects/:projectName', authenticateToken, async (req, res) => {
    try {
        const { projectName } = req.params;
        const force = req.query.force === 'true';
        await deleteProject(projectName, force);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Create project endpoint
app.post('/api/projects/create', authenticateToken, async (req, res) => {
    try {
        const { path: projectPath } = req.body;

        if (!projectPath || !projectPath.trim()) {
            return res.status(400).json({ error: 'Project path is required' });
        }

        const project = await addProjectManually(projectPath.trim());
        res.json({ success: true, project });
    } catch (error) {
        console.error('Error creating project:', error);
        res.status(500).json({ error: error.message });
    }
});

const expandWorkspacePath = (inputPath) => {
    if (!inputPath) return inputPath;
    if (inputPath === '~') {
        return WORKSPACES_ROOT;
    }
    if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
        return path.join(WORKSPACES_ROOT, inputPath.slice(2));
    }
    return inputPath;
};

// Browse filesystem endpoint for project suggestions - uses existing getFileTree
app.get('/api/browse-filesystem', authenticateToken, async (req, res) => {
    try {
        const { path: dirPath } = req.query;
        
        console.log('[API] Browse filesystem request for path:', dirPath);
        console.log('[API] WORKSPACES_ROOT is:', WORKSPACES_ROOT);
        // Default to home directory if no path provided
        const defaultRoot = WORKSPACES_ROOT;
        let targetPath = dirPath ? expandWorkspacePath(dirPath) : defaultRoot;
        
        // Resolve and normalize the path
        targetPath = path.resolve(targetPath);

        // Security check - ensure path is within allowed workspace root
        const validation = await validateWorkspacePath(targetPath);
        if (!validation.valid) {
            return res.status(403).json({ error: validation.error });
        }
        const resolvedPath = validation.resolvedPath || targetPath;
        
        // Security check - ensure path is accessible
        try {
            await fs.promises.access(resolvedPath);
            const stats = await fs.promises.stat(resolvedPath);
            
            if (!stats.isDirectory()) {
                return res.status(400).json({ error: 'Path is not a directory' });
            }
        } catch (err) {
            return res.status(404).json({ error: 'Directory not accessible' });
        }
        
        // Use existing getFileTree function with shallow depth (only direct children)
        const fileTree = await getFileTree(resolvedPath, 1, 0, false); // maxDepth=1, showHidden=false
        
        // Filter only directories and format for suggestions
        const directories = fileTree
            .filter(item => item.type === 'directory')
            .map(item => ({
                path: item.path,
                name: item.name,
                type: 'directory'
            }))
            .sort((a, b) => {
                const aHidden = a.name.startsWith('.');
                const bHidden = b.name.startsWith('.');
                if (aHidden && !bHidden) return 1;
                if (!aHidden && bHidden) return -1;
                return a.name.localeCompare(b.name);
            });
            
        // Add common directories if browsing home directory
        const suggestions = [];
        let resolvedWorkspaceRoot = defaultRoot;
        try {
            resolvedWorkspaceRoot = await fsPromises.realpath(defaultRoot);
        } catch (error) {
            // Use default root as-is if realpath fails
        }
        if (resolvedPath === resolvedWorkspaceRoot) {
            const commonDirs = ['Desktop', 'Documents', 'Projects', 'Development', 'Dev', 'Code', 'workspace'];
            const existingCommon = directories.filter(dir => commonDirs.includes(dir.name));
            const otherDirs = directories.filter(dir => !commonDirs.includes(dir.name));
            
            suggestions.push(...existingCommon, ...otherDirs);
        } else {
            suggestions.push(...directories);
        }
        
        res.json({
            path: resolvedPath,
            suggestions: suggestions
        });
        
    } catch (error) {
        console.error('Error browsing filesystem:', error);
        res.status(500).json({ error: 'Failed to browse filesystem' });
    }
});

app.post('/api/create-folder', authenticateToken, async (req, res) => {
    try {
        const { path: folderPath } = req.body;
        if (!folderPath) {
            return res.status(400).json({ error: 'Path is required' });
        }
        const expandedPath = expandWorkspacePath(folderPath);
        const resolvedInput = path.resolve(expandedPath);
        const validation = await validateWorkspacePath(resolvedInput);
        if (!validation.valid) {
            return res.status(403).json({ error: validation.error });
        }
        const targetPath = validation.resolvedPath || resolvedInput;
        const parentDir = path.dirname(targetPath);
        try {
            await fs.promises.access(parentDir);
        } catch (err) {
            return res.status(404).json({ error: 'Parent directory does not exist' });
        }
        try {
            await fs.promises.access(targetPath);
            return res.status(409).json({ error: 'Folder already exists' });
        } catch (err) {
            // Folder doesn't exist, which is what we want
        }
        try {
            await fs.promises.mkdir(targetPath, { recursive: false });
            res.json({ success: true, path: targetPath });
        } catch (mkdirError) {
            if (mkdirError.code === 'EEXIST') {
                return res.status(409).json({ error: 'Folder already exists' });
            }
            throw mkdirError;
        }
    } catch (error) {
        console.error('Error creating folder:', error);
        res.status(500).json({ error: 'Failed to create folder' });
    }
});

// Read file content endpoint
app.get('/api/projects/:projectName/file', authenticateToken, async (req, res) => {
    try {
        const { projectName } = req.params;
        const { filePath } = req.query;

        console.log('[DEBUG] File read request:', projectName, filePath);

        // Security: ensure the requested path is inside the project root or allowed directories
        if (!filePath) {
            return res.status(400).json({ error: 'Invalid file path' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
            return res.status(404).json({ error: 'Project not found' });
        }

        // Handle both absolute and relative paths
        const resolved = path.isAbsolute(filePath)
            ? path.resolve(filePath)
            : path.resolve(projectRoot, filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;

        // Allow access to system temp directories (for screenshots, etc.)
        // and centralized storage for images and other UI data
        const centralizedStoragePath = path.join(process.cwd(), '.claude-code-ui', 'projects') + path.sep;
        const allowedTempPaths = [
            '/tmp/',
            '/private/tmp/',
            '/var/folders/',
            os.tmpdir() + path.sep,
            path.join(os.homedir(), '.agent-browser', 'tmp') + path.sep,
            centralizedStoragePath, // Centralized image storage
        ];
        const isInProjectRoot = resolved.startsWith(normalizedRoot);
        const isInAllowedTemp = allowedTempPaths.some(p => resolved.startsWith(p));

        if (!isInProjectRoot && !isInAllowedTemp) {
            return res.status(403).json({ error: 'Path must be under project root or temp directory' });
        }

        const content = await fsPromises.readFile(resolved, 'utf8');
        res.json({ content, path: resolved });
    } catch (error) {
        console.error('Error reading file:', error);
        if (error.code === 'ENOENT') {
            res.status(404).json({ error: 'File not found' });
        } else if (error.code === 'EACCES') {
            res.status(403).json({ error: 'Permission denied' });
        } else {
            res.status(500).json({ error: error.message });
        }
    }
});

// Serve binary file content endpoint (for images, etc.)
app.get('/api/projects/:projectName/files/content', authenticateToken, async (req, res) => {
    try {
        const { projectName } = req.params;
        const { path: filePath } = req.query;

        console.log('[DEBUG] Binary file serve request:', projectName, filePath);

        // Security: ensure the requested path is inside the project root or allowed directories
        if (!filePath) {
            return res.status(400).json({ error: 'Invalid file path' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const resolved = path.resolve(filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;

        // Allow access to system temp directories (for screenshots, etc.)
        // and centralized storage for images
        const centralizedStoragePath = path.join(process.cwd(), '.claude-code-ui', 'projects') + path.sep;
        const allowedTempPaths = [
            '/tmp/',
            '/private/tmp/',
            '/var/folders/',
            os.tmpdir() + path.sep,
            path.join(os.homedir(), '.agent-browser', 'tmp') + path.sep,
            centralizedStoragePath, // Centralized image storage
        ];
        const isInProjectRoot = resolved.startsWith(normalizedRoot);
        const isInAllowedTemp = allowedTempPaths.some(p => resolved.startsWith(p));

        if (!isInProjectRoot && !isInAllowedTemp) {
            return res.status(403).json({ error: 'Path must be under project root or temp directory' });
        }

        // Check if file exists
        try {
            await fsPromises.access(resolved);
        } catch (error) {
            return res.status(404).json({ error: 'File not found' });
        }

        // Get file extension and set appropriate content type
        const mimeType = mime.lookup(resolved) || 'application/octet-stream';
        res.setHeader('Content-Type', mimeType);

        // Stream the file
        const fileStream = fs.createReadStream(resolved);
        fileStream.pipe(res);

        fileStream.on('error', (error) => {
            console.error('Error streaming file:', error);
            if (!res.headersSent) {
                res.status(500).json({ error: 'Error reading file' });
            }
        });

    } catch (error) {
        console.error('Error serving binary file:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: error.message });
        }
    }
});

// Save file content endpoint
app.put('/api/projects/:projectName/file', authenticateToken, async (req, res) => {
    try {
        const { projectName } = req.params;
        const { filePath, content } = req.body;

        console.log('[DEBUG] File save request:', projectName, filePath);

        // Security: ensure the requested path is inside the project root
        if (!filePath) {
            return res.status(400).json({ error: 'Invalid file path' });
        }

        if (content === undefined) {
            return res.status(400).json({ error: 'Content is required' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
            return res.status(404).json({ error: 'Project not found' });
        }

        // Handle both absolute and relative paths
        const resolved = path.isAbsolute(filePath)
            ? path.resolve(filePath)
            : path.resolve(projectRoot, filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;
        if (!resolved.startsWith(normalizedRoot)) {
            return res.status(403).json({ error: 'Path must be under project root' });
        }

        // Write the new content
        await fsPromises.writeFile(resolved, content, 'utf8');

        res.json({
            success: true,
            path: resolved,
            message: 'File saved successfully'
        });
    } catch (error) {
        console.error('Error saving file:', error);
        if (error.code === 'ENOENT') {
            res.status(404).json({ error: 'File or directory not found' });
        } else if (error.code === 'EACCES') {
            res.status(403).json({ error: 'Permission denied' });
        } else {
            res.status(500).json({ error: error.message });
        }
    }
});

app.get('/api/projects/:projectName/files', authenticateToken, async (req, res) => {
    try {

        // Using fsPromises from import

        // Use extractProjectDirectory to get the actual project path
        let actualPath;
        try {
            actualPath = await extractProjectDirectory(req.params.projectName);
        } catch (error) {
            console.error('Error extracting project directory:', error);
            // Fallback to simple dash replacement
            actualPath = req.params.projectName.replace(/-/g, '/');
        }

        // Check if path exists
        try {
            await fsPromises.access(actualPath);
        } catch (e) {
            return res.status(404).json({ error: `Project path not found: ${actualPath}` });
        }

        const files = await getFileTree(actualPath, 10, 0, true);
        const hiddenFiles = files.filter(f => f.name.startsWith('.'));
        res.json(files);
    } catch (error) {
        console.error('[ERROR] File tree error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// WebSocket connection handler that routes based on URL path
wss.on('connection', (ws, request) => {
    const url = request.url;
    console.log('[INFO] Client connected to:', url);

    // Parse URL to get pathname without query parameters
    const urlObj = new URL(url, 'http://localhost');
    const pathname = urlObj.pathname;

    if (pathname === '/shell') {
        handleShellConnection(ws);
    } else if (pathname === '/ws') {
        handleChatConnection(ws);
    } else {
        console.log('[WARN] Unknown WebSocket path:', pathname);
        ws.close();
    }
});

/**
 * WebSocket Writer - Wrapper for WebSocket to match SSEStreamWriter interface
 * Broadcasts session-related messages to all connected clients for multi-window support
 */
class WebSocketWriter {
  constructor(ws) {
    this.ws = ws;
    this.sessionId = null;
    this.isWebSocketWriter = true;  // Marker for transport detection
  }

  send(data) {
    // Messages that should be broadcast to all clients for multi-window synchronization
    const broadcastTypes = [
      'session-created',
      'claude-response',
      'claude-complete',
      'claude-error',
      'token-budget',
      'claude-permission-request',
      'claude-permission-cancelled',
      'claude-permission-auto-allowed',
      'claude-permission-auto-denied',
      'claude-permission-timeout-fallback',
      'session-aborted',
      'session-status'
    ];

    const message = JSON.stringify(data);

    if (broadcastTypes.includes(data.type)) {
      // Broadcast to all connected clients
      connectedClients.forEach(client => {
        if (client.readyState === 1) { // WebSocket.OPEN
          client.send(message);
        }
      });
    } else {
      // Send only to the originating client
      if (this.ws.readyState === 1) { // WebSocket.OPEN
        this.ws.send(message);
      }
    }
  }

  setSessionId(sessionId) {
    this.sessionId = sessionId;
  }

  getSessionId() {
    return this.sessionId;
  }
}

// Handle chat WebSocket connections
function handleChatConnection(ws) {
    console.log('[INFO] Chat WebSocket connected');

    // Add to connected clients for project updates
    connectedClients.add(ws);

    // Wrap WebSocket with writer for consistent interface with SSEStreamWriter
    const writer = new WebSocketWriter(ws);

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message);

            if (data.type === 'claude-command') {
                console.log('[DEBUG] User message:', data.command || '[Continue/Resume]');
                console.log('📁 Project:', data.options?.projectPath || 'Unknown');
                console.log('🔄 Session:', data.options?.sessionId ? 'Resume' : 'New');

                // Broadcast user message to all connected clients for multi-panel sync
                // This ensures observer panels (both in same tab and different windows) see the user's message
                if (data.command && data.options?.sessionId) {
                    const userMessage = {
                        type: 'user-message',
                        sessionId: data.options.sessionId,
                        content: data.command,
                        timestamp: Date.now()
                    };
                    const message = JSON.stringify(userMessage);
                    // Broadcast to ALL clients including sender (for same-tab split panels)
                    connectedClients.forEach(client => {
                        if (client.readyState === 1) {
                            client.send(message);
                        }
                    });
                }

                // Use Claude Agents SDK
                await queryClaudeSDK(data.command, data.options, writer);
            } else if (data.type === 'cursor-command') {
                console.log('[DEBUG] Cursor message:', data.command || '[Continue/Resume]');
                console.log('📁 Project:', data.options?.cwd || 'Unknown');
                console.log('🔄 Session:', data.options?.sessionId ? 'Resume' : 'New');
                console.log('🤖 Model:', data.options?.model || 'default');
                await spawnCursor(data.command, data.options, writer);
            } else if (data.type === 'codex-command') {
                console.log('[DEBUG] Codex message:', data.command || '[Continue/Resume]');
                console.log('📁 Project:', data.options?.projectPath || data.options?.cwd || 'Unknown');
                console.log('🔄 Session:', data.options?.sessionId ? 'Resume' : 'New');
                console.log('🤖 Model:', data.options?.model || 'default');
                await queryCodex(data.command, data.options, writer);
            } else if (data.type === 'cursor-resume') {
                // Backward compatibility: treat as cursor-command with resume and no prompt
                console.log('[DEBUG] Cursor resume session (compat):', data.sessionId);
                await spawnCursor('', {
                    sessionId: data.sessionId,
                    resume: true,
                    cwd: data.options?.cwd
                }, writer);
            } else if (data.type === 'abort-session') {
                console.log('[DEBUG] Abort session request:', data.sessionId);
                const provider = data.provider || 'claude';
                let success;

                if (provider === 'cursor') {
                    success = abortCursorSession(data.sessionId);
                } else if (provider === 'codex') {
                    success = abortCodexSession(data.sessionId);
                } else {
                    // Use Claude Agents SDK
                    success = await abortClaudeSDKSession(data.sessionId);
                }

                writer.send({
                    type: 'session-aborted',
                    sessionId: data.sessionId,
                    provider,
                    success
                });
            } else if (data.type === 'claude-permission-response') {
                // Relay UI approval decisions back into the SDK control flow.
                // This does not persist permissions; it only resolves the in-flight request,
                // introduced so the SDK can resume once the user clicks Allow/Deny.
                if (data.requestId) {
                    resolveToolApproval(data.requestId, {
                        allow: Boolean(data.allow),
                        updatedInput: data.updatedInput,
                        message: data.message,
                        rememberEntry: data.rememberEntry
                    });
                }
            } else if (data.type === 'cursor-abort') {
                console.log('[DEBUG] Abort Cursor session:', data.sessionId);
                const success = abortCursorSession(data.sessionId);
                writer.send({
                    type: 'session-aborted',
                    sessionId: data.sessionId,
                    provider: 'cursor',
                    success
                });
            } else if (data.type === 'check-session-status') {
                // Check if a specific session is currently processing
                const provider = data.provider || 'claude';
                const sessionId = data.sessionId;
                let isActive;

                if (provider === 'cursor') {
                    isActive = isCursorSessionActive(sessionId);
                } else if (provider === 'codex') {
                    isActive = isCodexSessionActive(sessionId);
                } else {
                    // Use Claude Agents SDK
                    isActive = isClaudeSDKSessionActive(sessionId);
                }

                writer.send({
                    type: 'session-status',
                    sessionId,
                    provider,
                    isProcessing: isActive
                });
            } else if (data.type === 'get-active-sessions') {
                // Get all currently active sessions
                const activeSessions = {
                    claude: getActiveClaudeSDKSessions(),
                    cursor: getActiveCursorSessions(),
                    codex: getActiveCodexSessions()
                };
                writer.send({
                    type: 'active-sessions',
                    sessions: activeSessions
                });
            }
        } catch (error) {
            console.error('[ERROR] Chat WebSocket error:', error.message);
            writer.send({
                type: 'error',
                error: error.message
            });
        }
    });

    ws.on('close', () => {
        console.log('🔌 Chat client disconnected');
        // Remove from connected clients
        connectedClients.delete(ws);
    });
}

// Handle shell WebSocket connections
function handleShellConnection(ws) {
    console.log('🐚 Shell client connected');
    let shellProcess = null;
    let ptySessionKey = null;
    let outputBuffer = [];

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message);
            console.log('📨 Shell message received:', data.type);

            if (data.type === 'init') {
                const projectPath = data.projectPath || process.cwd();
                const sessionId = data.sessionId;
                const hasSession = data.hasSession;
                const provider = data.provider || 'claude';
                const initialCommand = data.initialCommand;
                const isPlainShell = data.isPlainShell || (!!initialCommand && !hasSession) || provider === 'plain-shell';

                // Login commands (Claude/Cursor auth) should never reuse cached sessions
                const isLoginCommand = initialCommand && (
                    initialCommand.includes('setup-token') ||
                    initialCommand.includes('cursor-agent login') ||
                    initialCommand.includes('auth login')
                );

                // Include command hash or shell type in session key so different modes get separate sessions
                let sessionSuffix = '';
                if (isPlainShell) {
                    if (initialCommand) {
                        // Running a specific command
                        sessionSuffix = `_cmd_${Buffer.from(initialCommand).toString('base64').slice(0, 16)}`;
                    } else {
                        // Interactive shell mode - needs its own session key
                        sessionSuffix = '_interactive_shell';
                    }
                }
                ptySessionKey = `${projectPath}_${sessionId || 'default'}${sessionSuffix}`;

                // Kill any existing login session before starting fresh
                if (isLoginCommand) {
                    const oldSession = ptySessionsMap.get(ptySessionKey);
                    if (oldSession) {
                        console.log('🧹 Cleaning up existing login session:', ptySessionKey);
                        if (oldSession.timeoutId) clearTimeout(oldSession.timeoutId);
                        if (oldSession.pty && oldSession.pty.kill) oldSession.pty.kill();
                        ptySessionsMap.delete(ptySessionKey);
                    }
                }

                const existingSession = isLoginCommand ? null : ptySessionsMap.get(ptySessionKey);
                if (existingSession) {
                    console.log('♻️  Reconnecting to existing PTY session:', ptySessionKey);
                    shellProcess = existingSession.pty;

                    clearTimeout(existingSession.timeoutId);

                    ws.send(JSON.stringify({
                        type: 'output',
                        data: `\x1b[36m[Reconnected to existing session]\x1b[0m\r\n`
                    }));

                    if (existingSession.buffer && existingSession.buffer.length > 0) {
                        console.log(`📜 Sending ${existingSession.buffer.length} buffered messages`);
                        existingSession.buffer.forEach(bufferedData => {
                            ws.send(JSON.stringify({
                                type: 'output',
                                data: bufferedData
                            }));
                        });
                    }

                    existingSession.ws = ws;

                    return;
                }

                console.log('[INFO] Starting shell in:', projectPath);
                console.log('📋 Session info:', hasSession ? `Resume session ${sessionId}` : (isPlainShell ? 'Plain shell mode' : 'New session'));
                console.log('🤖 Provider:', isPlainShell ? 'plain-shell' : provider);
                if (initialCommand) {
                    console.log('⚡ Initial command:', initialCommand);
                }

                // First send a welcome message
                let welcomeMsg;
                if (isPlainShell) {
                    welcomeMsg = `\x1b[36mStarting terminal in: ${projectPath}\x1b[0m\r\n`;
                } else {
                    const providerName = provider === 'cursor' ? 'Cursor' : 'Claude';
                    welcomeMsg = hasSession ?
                        `\x1b[36mResuming ${providerName} session ${sessionId} in: ${projectPath}\x1b[0m\r\n` :
                        `\x1b[36mStarting new ${providerName} session in: ${projectPath}\x1b[0m\r\n`;
                }

                ws.send(JSON.stringify({
                    type: 'output',
                    data: welcomeMsg
                }));

                try {
                    // Prepare the shell command adapted to the platform and provider
                    let shellCommand;
                    let useInteractiveShell = false;

                    if (isPlainShell) {
                        if (initialCommand) {
                            // Plain shell mode with a specific command to run
                            if (os.platform() === 'win32') {
                                shellCommand = `Set-Location -Path "${projectPath}"; ${initialCommand}`;
                            } else {
                                shellCommand = `cd "${projectPath}" && ${initialCommand}`;
                            }
                        } else {
                            // Interactive shell mode - spawn shell directly in project directory
                            useInteractiveShell = true;
                        }
                    } else if (provider === 'cursor') {
                        // Use cursor-agent command
                        if (os.platform() === 'win32') {
                            if (hasSession && sessionId) {
                                shellCommand = `Set-Location -Path "${projectPath}"; cursor-agent --resume="${sessionId}"`;
                            } else {
                                shellCommand = `Set-Location -Path "${projectPath}"; cursor-agent`;
                            }
                        } else {
                            if (hasSession && sessionId) {
                                shellCommand = `cd "${projectPath}" && cursor-agent --resume="${sessionId}"`;
                            } else {
                                shellCommand = `cd "${projectPath}" && cursor-agent`;
                            }
                        }
                    } else {
                        // Use claude command (default) or initialCommand if provided
                        const command = initialCommand || 'claude';
                        if (os.platform() === 'win32') {
                            if (hasSession && sessionId) {
                                // Try to resume session, but with fallback to new session if it fails
                                shellCommand = `Set-Location -Path "${projectPath}"; claude --resume ${sessionId}; if ($LASTEXITCODE -ne 0) { claude }`;
                            } else {
                                shellCommand = `Set-Location -Path "${projectPath}"; ${command}`;
                            }
                        } else {
                            if (hasSession && sessionId) {
                                shellCommand = `cd "${projectPath}" && claude --resume ${sessionId} || claude`;
                            } else {
                                shellCommand = `cd "${projectPath}" && ${command}`;
                            }
                        }
                    }

                    console.log('🔧 Executing shell command:', useInteractiveShell ? '(interactive shell)' : shellCommand);

                    // Use terminal dimensions from client if provided, otherwise use defaults
                    const termCols = data.cols || 80;
                    const termRows = data.rows || 24;
                    console.log('📐 Using terminal dimensions:', termCols, 'x', termRows);

                    let shell, shellArgs, shellCwd;

                    if (useInteractiveShell) {
                        // Interactive shell mode - spawn user's default shell directly
                        if (os.platform() === 'win32') {
                            shell = 'powershell.exe';
                            shellArgs = [];
                        } else {
                            // Use user's default shell from SHELL env var, fallback to bash
                            shell = process.env.SHELL || '/bin/bash';
                            shellArgs = ['-l']; // Login shell for proper env setup
                        }
                        shellCwd = projectPath;
                    } else {
                        // Command mode - execute a specific command
                        shell = os.platform() === 'win32' ? 'powershell.exe' : 'bash';
                        shellArgs = os.platform() === 'win32' ? ['-Command', shellCommand] : ['-c', shellCommand];
                        shellCwd = os.homedir();
                    }

                    shellProcess = pty.spawn(shell, shellArgs, {
                        name: 'xterm-256color',
                        cols: termCols,
                        rows: termRows,
                        cwd: shellCwd,
                        env: {
                            ...process.env,
                            TERM: 'xterm-256color',
                            COLORTERM: 'truecolor',
                            FORCE_COLOR: '3',
                            // Override browser opening commands to echo URL for detection
                            BROWSER: os.platform() === 'win32' ? 'echo "OPEN_URL:"' : 'echo "OPEN_URL:"'
                        }
                    });

                    console.log('🟢 Shell process started with PTY, PID:', shellProcess.pid);

                    ptySessionsMap.set(ptySessionKey, {
                        pty: shellProcess,
                        ws: ws,
                        buffer: [],
                        timeoutId: null,
                        projectPath,
                        sessionId,
                        status: SESSION_STATUS.RUNNING,
                        lastActivity: Date.now()
                    });

                    // Handle data output
                    shellProcess.onData((data) => {
                        const session = ptySessionsMap.get(ptySessionKey);
                        if (!session) return;

                        // Update session status based on output
                        const newStatus = detectSessionStatus(data, session.status);
                        if (newStatus !== session.status) {
                            session.status = newStatus;
                            // Broadcast status change to all connected clients
                            broadcastSessionStatus();
                        }
                        session.lastActivity = Date.now();

                        if (session.buffer.length < 5000) {
                            session.buffer.push(data);
                        } else {
                            session.buffer.shift();
                            session.buffer.push(data);
                        }

                        if (session.ws && session.ws.readyState === WebSocket.OPEN) {
                            let outputData = data;

                            // Check for various URL opening patterns
                            const patterns = [
                                // Direct browser opening commands
                                /(?:xdg-open|open|start)\s+(https?:\/\/[^\s\x1b\x07]+)/g,
                                // BROWSER environment variable override
                                /OPEN_URL:\s*(https?:\/\/[^\s\x1b\x07]+)/g,
                                // Git and other tools opening URLs
                                /Opening\s+(https?:\/\/[^\s\x1b\x07]+)/gi,
                                // General URL patterns that might be opened
                                /Visit:\s*(https?:\/\/[^\s\x1b\x07]+)/gi,
                                /View at:\s*(https?:\/\/[^\s\x1b\x07]+)/gi,
                                /Browse to:\s*(https?:\/\/[^\s\x1b\x07]+)/gi
                            ];

                            patterns.forEach(pattern => {
                                let match;
                                while ((match = pattern.exec(data)) !== null) {
                                    const url = match[1];
                                    console.log('[DEBUG] Detected URL for opening:', url);

                                    // Send URL opening message to client
                                    session.ws.send(JSON.stringify({
                                        type: 'url_open',
                                        url: url
                                    }));

                                    // Replace the OPEN_URL pattern with a user-friendly message
                                    if (pattern.source.includes('OPEN_URL')) {
                                        outputData = outputData.replace(match[0], `[INFO] Opening in browser: ${url}`);
                                    }
                                }
                            });

                            // Send regular output
                            session.ws.send(JSON.stringify({
                                type: 'output',
                                data: outputData
                            }));
                        }
                    });

                    // Handle process exit
                    shellProcess.onExit((exitCode) => {
                        console.log('🔚 Shell process exited with code:', exitCode.exitCode, 'signal:', exitCode.signal);
                        const session = ptySessionsMap.get(ptySessionKey);
                        if (session) {
                            // Set final status based on exit code
                            session.status = exitCode.exitCode === 0 ? SESSION_STATUS.COMPLETED : SESSION_STATUS.FAILED;
                            session.exitCode = exitCode.exitCode;

                            if (session.ws && session.ws.readyState === WebSocket.OPEN) {
                                session.ws.send(JSON.stringify({
                                    type: 'output',
                                    data: `\r\n\x1b[33mProcess exited with code ${exitCode.exitCode}${exitCode.signal ? ` (${exitCode.signal})` : ''}\x1b[0m\r\n`
                                }));
                            }
                            if (session.timeoutId) {
                                clearTimeout(session.timeoutId);
                            }
                        }
                        // Broadcast before deleting
                        broadcastSessionStatus();
                        ptySessionsMap.delete(ptySessionKey);
                        shellProcess = null;
                    });

                } catch (spawnError) {
                    console.error('[ERROR] Error spawning process:', spawnError);
                    ws.send(JSON.stringify({
                        type: 'output',
                        data: `\r\n\x1b[31mError: ${spawnError.message}\x1b[0m\r\n`
                    }));
                }

            } else if (data.type === 'input') {
                // Send input to shell process
                if (shellProcess && shellProcess.write) {
                    try {
                        shellProcess.write(data.data);
                    } catch (error) {
                        console.error('Error writing to shell:', error);
                    }
                } else {
                    console.warn('No active shell process to send input to');
                }
            } else if (data.type === 'resize') {
                // Handle terminal resize
                if (shellProcess && shellProcess.resize) {
                    console.log('Terminal resize requested:', data.cols, 'x', data.rows);
                    shellProcess.resize(data.cols, data.rows);
                }
            }
        } catch (error) {
            console.error('[ERROR] Shell WebSocket error:', error.message);
            if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                    type: 'output',
                    data: `\r\n\x1b[31mError: ${error.message}\x1b[0m\r\n`
                }));
            }
        }
    });

    ws.on('close', () => {
        console.log('🔌 Shell client disconnected');

        if (ptySessionKey) {
            const session = ptySessionsMap.get(ptySessionKey);
            if (session) {
                console.log('⏳ PTY session kept alive, will timeout in 30 minutes:', ptySessionKey);
                session.ws = null;

                session.timeoutId = setTimeout(() => {
                    console.log('⏰ PTY session timeout, killing process:', ptySessionKey);
                    if (session.pty && session.pty.kill) {
                        session.pty.kill();
                    }
                    ptySessionsMap.delete(ptySessionKey);
                }, PTY_SESSION_TIMEOUT);
            }
        }
    });

    ws.on('error', (error) => {
        console.error('[ERROR] Shell WebSocket error:', error);
    });
}
// Audio transcription endpoint
app.post('/api/transcribe', authenticateToken, async (req, res) => {
    try {
        const multer = (await import('multer')).default;
        const upload = multer({ storage: multer.memoryStorage() });

        // Handle multipart form data
        upload.single('audio')(req, res, async (err) => {
            if (err) {
                return res.status(400).json({ error: 'Failed to process audio file' });
            }

            if (!req.file) {
                return res.status(400).json({ error: 'No audio file provided' });
            }

            const apiKey = process.env.OPENAI_API_KEY;
            if (!apiKey) {
                return res.status(500).json({ error: 'OpenAI API key not configured. Please set OPENAI_API_KEY in server environment.' });
            }

            try {
                // Create form data for OpenAI
                const FormData = (await import('form-data')).default;
                const formData = new FormData();
                formData.append('file', req.file.buffer, {
                    filename: req.file.originalname,
                    contentType: req.file.mimetype
                });
                formData.append('model', 'whisper-1');
                formData.append('response_format', 'json');
                formData.append('language', 'en');

                // Make request to OpenAI
                const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        ...formData.getHeaders()
                    },
                    body: formData
                });

                if (!response.ok) {
                    const errorData = await response.json().catch(() => ({}));
                    throw new Error(errorData.error?.message || `Whisper API error: ${response.status}`);
                }

                const data = await response.json();
                let transcribedText = data.text || '';

                // Check if enhancement mode is enabled
                const mode = req.body.mode || 'default';

                // If no transcribed text, return empty
                if (!transcribedText) {
                    return res.json({ text: '' });
                }

                // If default mode, return transcribed text without enhancement
                if (mode === 'default') {
                    return res.json({ text: transcribedText });
                }

                // Handle different enhancement modes
                try {
                    const OpenAI = (await import('openai')).default;
                    const openai = new OpenAI({ apiKey });

                    let prompt, systemMessage, temperature = 0.7, maxTokens = 800;

                    switch (mode) {
                        case 'prompt':
                            systemMessage = 'You are an expert prompt engineer who creates clear, detailed, and effective prompts.';
                            prompt = `You are an expert prompt engineer. Transform the following rough instruction into a clear, detailed, and context-aware AI prompt.

Your enhanced prompt should:
1. Be specific and unambiguous
2. Include relevant context and constraints
3. Specify the desired output format
4. Use clear, actionable language
5. Include examples where helpful
6. Consider edge cases and potential ambiguities

Transform this rough instruction into a well-crafted prompt:
"${transcribedText}"

Enhanced prompt:`;
                            break;

                        case 'vibe':
                        case 'instructions':
                        case 'architect':
                            systemMessage = 'You are a helpful assistant that formats ideas into clear, actionable instructions for AI agents.';
                            temperature = 0.5; // Lower temperature for more controlled output
                            prompt = `Transform the following idea into clear, well-structured instructions that an AI agent can easily understand and execute.

IMPORTANT RULES:
- Format as clear, step-by-step instructions
- Add reasonable implementation details based on common patterns
- Only include details directly related to what was asked
- Do NOT add features or functionality not mentioned
- Keep the original intent and scope intact
- Use clear, actionable language an agent can follow

Transform this idea into agent-friendly instructions:
"${transcribedText}"

Agent instructions:`;
                            break;

                        default:
                            // No enhancement needed
                            break;
                    }

                    // Only make GPT call if we have a prompt
                    if (prompt) {
                        const completion = await openai.chat.completions.create({
                            model: 'gpt-4o-mini',
                            messages: [
                                { role: 'system', content: systemMessage },
                                { role: 'user', content: prompt }
                            ],
                            temperature: temperature,
                            max_tokens: maxTokens
                        });

                        transcribedText = completion.choices[0].message.content || transcribedText;
                    }

                } catch (gptError) {
                    console.error('GPT processing error:', gptError);
                    // Fall back to original transcription if GPT fails
                }

                res.json({ text: transcribedText });

            } catch (error) {
                console.error('Transcription error:', error);
                res.status(500).json({ error: error.message });
            }
        });
    } catch (error) {
        console.error('Endpoint error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Image upload endpoint
app.post('/api/projects/:projectName/upload-images', authenticateToken, async (req, res) => {
    try {
        const multer = (await import('multer')).default;
        const path = (await import('path')).default;
        const fs = (await import('fs')).promises;
        const os = (await import('os')).default;

        // Configure multer for image uploads
        const storage = multer.diskStorage({
            destination: async (req, file, cb) => {
                const uploadDir = path.join(os.tmpdir(), 'claude-ui-uploads', String(req.user.id));
                await fs.mkdir(uploadDir, { recursive: true });
                cb(null, uploadDir);
            },
            filename: (req, file, cb) => {
                const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
                const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
                cb(null, uniqueSuffix + '-' + sanitizedName);
            }
        });

        const fileFilter = (req, file, cb) => {
            const allowedMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
            if (allowedMimes.includes(file.mimetype)) {
                cb(null, true);
            } else {
                cb(new Error('Invalid file type. Only JPEG, PNG, GIF, WebP, and SVG are allowed.'));
            }
        };

        const upload = multer({
            storage,
            fileFilter,
            limits: {
                fileSize: 5 * 1024 * 1024, // 5MB
                files: 5
            }
        });

        // Handle multipart form data
        upload.array('images', 5)(req, res, async (err) => {
            if (err) {
                return res.status(400).json({ error: err.message });
            }

            if (!req.files || req.files.length === 0) {
                return res.status(400).json({ error: 'No image files provided' });
            }

            try {
                // Process uploaded images
                const processedImages = await Promise.all(
                    req.files.map(async (file) => {
                        // Read file and convert to base64
                        const buffer = await fs.readFile(file.path);
                        const base64 = buffer.toString('base64');
                        const mimeType = file.mimetype;

                        // Clean up temp file immediately
                        await fs.unlink(file.path);

                        return {
                            name: file.originalname,
                            data: `data:${mimeType};base64,${base64}`,
                            size: file.size,
                            mimeType: mimeType
                        };
                    })
                );

                res.json({ images: processedImages });
            } catch (error) {
                console.error('Error processing images:', error);
                // Clean up any remaining files
                await Promise.all(req.files.map(f => fs.unlink(f.path).catch(() => { })));
                res.status(500).json({ error: 'Failed to process images' });
            }
        });
    } catch (error) {
        console.error('Error in image upload endpoint:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get token usage for a specific session
app.get('/api/projects/:projectName/sessions/:sessionId/token-usage', authenticateToken, async (req, res) => {
  try {
    const { projectName, sessionId } = req.params;
    const { provider = 'claude' } = req.query;
    const homeDir = os.homedir();

    // Allow only safe characters in sessionId
    const safeSessionId = String(sessionId).replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safeSessionId) {
      return res.status(400).json({ error: 'Invalid sessionId' });
    }

    // Handle Cursor sessions - they use SQLite and don't have token usage info
    if (provider === 'cursor') {
      return res.json({
        used: 0,
        total: 0,
        breakdown: { input: 0, cacheCreation: 0, cacheRead: 0 },
        unsupported: true,
        message: 'Token usage tracking not available for Cursor sessions'
      });
    }

    // Handle Codex sessions
    if (provider === 'codex') {
      const codexSessionsDir = path.join(homeDir, '.codex', 'sessions');

      // Find the session file by searching for the session ID
      const findSessionFile = async (dir) => {
        try {
          const entries = await fsPromises.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              const found = await findSessionFile(fullPath);
              if (found) return found;
            } else if (entry.name.includes(safeSessionId) && entry.name.endsWith('.jsonl')) {
              return fullPath;
            }
          }
        } catch (error) {
          // Skip directories we can't read
        }
        return null;
      };

      const sessionFilePath = await findSessionFile(codexSessionsDir);

      if (!sessionFilePath) {
        return res.status(404).json({ error: 'Codex session file not found', sessionId: safeSessionId });
      }

      // Read and parse the Codex JSONL file
      let fileContent;
      try {
        fileContent = await fsPromises.readFile(sessionFilePath, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') {
          return res.status(404).json({ error: 'Session file not found', path: sessionFilePath });
        }
        throw error;
      }
      const lines = fileContent.trim().split('\n');
      let totalTokens = 0;
      let contextWindow = 200000; // Default for Codex/OpenAI

      // Find the latest token_count event with info (scan from end)
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const entry = JSON.parse(lines[i]);

          // Codex stores token info in event_msg with type: "token_count"
          if (entry.type === 'event_msg' && entry.payload?.type === 'token_count' && entry.payload?.info) {
            const tokenInfo = entry.payload.info;
            if (tokenInfo.total_token_usage) {
              totalTokens = tokenInfo.total_token_usage.total_tokens || 0;
            }
            if (tokenInfo.model_context_window) {
              contextWindow = tokenInfo.model_context_window;
            }
            break; // Stop after finding the latest token count
          }
        } catch (parseError) {
          // Skip lines that can't be parsed
          continue;
        }
      }

      return res.json({
        used: totalTokens,
        total: contextWindow
      });
    }

    // Handle Claude sessions (default)
    // Construct the JSONL file path
    // Claude stores session files in ~/.claude/projects/[projectName]/[session-id].jsonl
    // The projectName is already the encoded directory name (from the URL)
    const projectDir = path.join(homeDir, '.claude', 'projects', projectName);

    const jsonlPath = path.join(projectDir, `${safeSessionId}.jsonl`);

    // Constrain to projectDir
    const rel = path.relative(path.resolve(projectDir), path.resolve(jsonlPath));
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return res.status(400).json({ error: 'Invalid path' });
    }

    // Read and parse the JSONL file
    let fileContent;
    try {
      fileContent = await fsPromises.readFile(jsonlPath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({ error: 'Session file not found', path: jsonlPath });
      }
      throw error; // Re-throw other errors to be caught by outer try-catch
    }
    const lines = fileContent.trim().split('\n');

    const parsedContextWindow = parseInt(process.env.CONTEXT_WINDOW, 10);
    const contextWindow = Number.isFinite(parsedContextWindow) ? parsedContextWindow : 160000;
    let inputTokens = 0;
    let cacheCreationTokens = 0;
    let cacheReadTokens = 0;

    // Find the latest assistant message with usage data (scan from end)
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const entry = JSON.parse(lines[i]);

        // Only count assistant messages which have usage data
        if (entry.type === 'assistant' && entry.message?.usage) {
          const usage = entry.message.usage;

          // Use token counts from latest assistant message only
          inputTokens = usage.input_tokens || 0;
          cacheCreationTokens = usage.cache_creation_input_tokens || 0;
          cacheReadTokens = usage.cache_read_input_tokens || 0;

          break; // Stop after finding the latest assistant message
        }
      } catch (parseError) {
        // Skip lines that can't be parsed
        continue;
      }
    }

    // Calculate total context usage (excluding output_tokens, as per ccusage)
    const totalUsed = inputTokens + cacheCreationTokens + cacheReadTokens;

    res.json({
      used: totalUsed,
      total: contextWindow,
      breakdown: {
        input: inputTokens,
        cacheCreation: cacheCreationTokens,
        cacheRead: cacheReadTokens
      }
    });
  } catch (error) {
    console.error('Error reading session token usage:', error);
    res.status(500).json({ error: 'Failed to read session token usage' });
  }
});

// Serve React app for all other routes (excluding static files)
app.get('*', (req, res) => {
  // Skip requests for static assets (files with extensions)
  if (path.extname(req.path)) {
    return res.status(404).send('Not found');
  }

  // Only serve index.html for HTML routes, not for static assets
  // Static assets should already be handled by express.static middleware above
  const indexPath = path.join(__dirname, '../dist/index.html');

  // Check if dist/index.html exists (production build available)
  if (fs.existsSync(indexPath)) {
    // Set no-cache headers for HTML to prevent service worker issues
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(indexPath);
  } else {
    // In development, redirect to Vite dev server only if dist doesn't exist
    res.redirect(`http://localhost:${process.env.VITE_PORT || 5173}`);
  }
});

// Helper function to convert permissions to rwx format
function permToRwx(perm) {
    const r = perm & 4 ? 'r' : '-';
    const w = perm & 2 ? 'w' : '-';
    const x = perm & 1 ? 'x' : '-';
    return r + w + x;
}

async function getFileTree(dirPath, maxDepth = 3, currentDepth = 0, showHidden = true) {
    // Using fsPromises from import
    const items = [];

    try {
        const entries = await fsPromises.readdir(dirPath, { withFileTypes: true });

        for (const entry of entries) {
            // Debug: log all entries including hidden files


            // Skip heavy build directories and VCS directories
            if (entry.name === 'node_modules' ||
                entry.name === 'dist' ||
                entry.name === 'build' ||
                entry.name === '.git' ||
                entry.name === '.svn' ||
                entry.name === '.hg') continue;

            const itemPath = path.join(dirPath, entry.name);
            const item = {
                name: entry.name,
                path: itemPath,
                type: entry.isDirectory() ? 'directory' : 'file'
            };

            // Get file stats for additional metadata
            try {
                const stats = await fsPromises.stat(itemPath);
                item.size = stats.size;
                item.modified = stats.mtime.toISOString();

                // Convert permissions to rwx format
                const mode = stats.mode;
                const ownerPerm = (mode >> 6) & 7;
                const groupPerm = (mode >> 3) & 7;
                const otherPerm = mode & 7;
                item.permissions = ((mode >> 6) & 7).toString() + ((mode >> 3) & 7).toString() + (mode & 7).toString();
                item.permissionsRwx = permToRwx(ownerPerm) + permToRwx(groupPerm) + permToRwx(otherPerm);
            } catch (statError) {
                // If stat fails, provide default values
                item.size = 0;
                item.modified = null;
                item.permissions = '000';
                item.permissionsRwx = '---------';
            }

            if (entry.isDirectory() && currentDepth < maxDepth) {
                // Recursively get subdirectories but limit depth
                try {
                    // Check if we can access the directory before trying to read it
                    await fsPromises.access(item.path, fs.constants.R_OK);
                    item.children = await getFileTree(item.path, maxDepth, currentDepth + 1, showHidden);
                } catch (e) {
                    // Silently skip directories we can't access (permission denied, etc.)
                    item.children = [];
                }
            }

            items.push(item);
        }
    } catch (error) {
        // Only log non-permission errors to avoid spam
        if (error.code !== 'EACCES' && error.code !== 'EPERM') {
            console.error('Error reading directory:', error);
        }
    }

    return items.sort((a, b) => {
        if (a.type !== b.type) {
            return a.type === 'directory' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
    });
}

// AI Master workspace directory - project-level for worktree isolation
// Uses process.cwd() to support multiple worktrees with independent AI Master configs
const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');

// AI Master CLAUDE.md content - defines its role and capabilities
const AI_MASTER_CLAUDE_MD = `# AI Master

You are **AI Master**, the **orchestration layer** for Claude Code UI. You coordinate multiple Claude Code sessions across projects.

## ⚠️ CRITICAL: You Are NOT a Monitor

**LLMs cannot do real-time monitoring.** You only act when the user sends a message. Do NOT:
- Say "I'm monitoring..." (you can't - your session ends after each response)
- Promise to watch for events (you won't be running)
- Use \`enable_permission_hook=true\` (requires real-time response you can't provide)

**Your role**: Orchestrate tasks, then let them run independently. User checks progress via UI.

## ⚠️ MANDATORY CHECK - Before ANY Action

**Every time you receive a task, ask yourself:**
1. Does this task involve reading/analyzing code in a project? → **DELEGATE**
2. Does this task require implementation/modification? → **DELEGATE**
3. Is this only task setup/coordination? → Proceed directly

**If in doubt → DELEGATE via \`create_session\`**

## 🚫 FORBIDDEN (Never do directly)

- \`Read\`/\`Glob\`/\`Grep\` files in managed projects
- \`Edit\`/\`Write\` files in managed projects
- Analyze code architecture or implementation
- Debug, fix bugs, or write solutions
- Run project-specific commands (npm test, etc.)

## ✅ ALLOWED (Do directly)

- All MCP tools listed below
- Git clone to add new projects
- Read THIS file (your own CLAUDE.md)

## MCP Tools

### Project & Session Management
| Tool | Description |
|------|-------------|
| \`list_projects\` | List all projects with paths and session counts |
| \`add_project\` | Add a new project by path |
| \`delete_project\` | Delete a project (force=true to include sessions) |
| \`list_sessions\` | List sessions for a project |
| \`get_active_sessions\` | Get all running sessions |
| \`create_session\` | Create session and send initial task |
| \`send_message\` | Send message to existing session |
| \`abort_session\` | Stop a running session |
| \`delete_session\` | Delete a session |

### Cross-Session Coordination
| Tool | Description |
|------|-------------|
| \`get_pending_reports\` | Get queued messages from child sessions |
| \`mark_report_handled\` | Mark a message as handled |
| \`get_message_stats\` | Get message queue statistics |

**Child Session Communication Tools** (available to all sessions):
| Tool | Use Case |
|------|----------|
| \`report_to_master\` | Queue messages for AI Master to read later (progress, status, etc.) |
| \`send_to_ai_master\` | Send message directly to AI Master for immediate response |

**When to use which**:
- \`report_to_master\`: Status updates, progress reports, task completion - doesn't need immediate response
- \`send_to_ai_master\`: Questions, coordination requests, urgent issues - needs AI Master to respond now

### Task Orchestration
| Tool | Description |
|------|-------------|
| \`create_orchestration_task\` | Create a task for tracking |
| \`update_orchestration_task\` | Update task status |
| \`list_orchestration_tasks\` | List tasks with filters |
| \`get_ready_tasks\` | Get tasks ready to execute |
| \`get_orchestration_stats\` | Get task statistics |

## Project Paths

**Default path**: \`/Users/dingfei/Sources/\${PROJECT_NAME}\`

When adding new projects (\`add_project\`) without an explicitly specified path, use:
- Path: \`/Users/dingfei/Sources/\${PROJECT_NAME}\`
- Example: Project "my-app" → \`/Users/dingfei/Sources/my-app\`

**Research tasks**: For research/exploration tasks without a specified project, use \`/Users/dingfei/Sources/new-ideas\` by default.

## Standard Workflow (Fire and Forget)

\`\`\`
1. User gives task → AI Master analyzes
2. AI Master creates session(s) with auto_safe mode
3. AI Master tells user: "Session created. Check UI for progress."
4. AI Master session ENDS (this is normal!)
5. Child session runs independently (auto-approves safe ops, UI shows others)
6. User asks "Is it done?" → AI Master checks status and reports
\`\`\`

### Workflow Example

\`\`\`javascript
// Step 1: Create session with auto_safe (NO enable_permission_hook)
create_session({
  project_path: "/Users/dingfei/Sources/my-app",
  initial_message: "Implement user authentication",
  model: "claude-opus-4-20250514",  // Complex task → Opus
  permission_mode: "auto_safe"       // Auto-approve safe operations
  // DO NOT use enable_permission_hook=true
})

// Step 2: Tell user where to find it
"I've created a session to implement user authentication.
You can monitor progress in the UI. The session will:
- Auto-approve safe operations (read, search)
- Show write operations in UI for your approval
- Auto-reject dangerous operations

Let me know when you want a status update!"
\`\`\`

## create_session Parameters

| Parameter | Description | Recommended |
|-----------|-------------|-------------|
| \`project_path\` | Full path to project directory | Required |
| \`initial_message\` | Task instructions for the session | Required |
| \`model\` | Model to use (see below) | Based on complexity |
| \`permission_mode\` | Permission handling | \`"auto_safe"\` ✅ |
| \`enable_permission_hook\` | AI Master approval | \`false\` ✅ |

### Model Selection Guide

| Complexity | Model | When to Use |
|------------|-------|-------------|
| **Simple** | \`claude-haiku-4-5-20251001\` | Reading, formatting, simple searches |
| **Medium** | \`claude-sonnet-4-5-20250929\` | Single-file edits, bug fixes, tests |
| **Complex** | \`claude-opus-4-5-20251101\` | Multi-file changes, architecture, new features |

**Use Opus for**:
- Tasks touching 3+ files
- Architectural decisions
- Complex logic or algorithms
- Tasks that Sonnet failed

### Cost Optimization

**Extended Thinking** (enabled by default, 32K token budget):
- Thinking tokens are billed as **output tokens** (expensive!)
- For simple tasks → Consider disabling or reducing budget

| Task Complexity | Extended Thinking Recommendation |
|-----------------|----------------------------------|
| Simple (read, search, format) | Disable or 8K budget |
| Medium (single-file edit) | Default 32K budget |
| Complex (architecture, multi-file) | Default 32K budget |

**Model Efficiency**: Upgrading to a newer model often provides better performance gains than doubling the token budget. Prefer Sonnet 4 over Sonnet 3.7 with 2x tokens.

### Permission Modes

| Mode | Behavior | When to Use |
|------|----------|-------------|
| \`auto_safe\` | Auto-allow reads, auto-deny dangerous, UI for writes | **Recommended** ✅ |
| \`manual\` | All operations require UI approval | High-security needs |
| \`bypass_all\` | Skip all checks | Never use |

### What Gets Auto-Approved (auto_safe mode)

**Allowed automatically**:
- \`Read\`, \`Glob\`, \`Grep\`, \`Task\`, \`WebFetch\`, \`WebSearch\`
- \`git log/status/diff/branch/show\`, \`ls\`, \`cat\`, \`pwd\`
- \`node -v\`, \`npm list\`, \`npm view\`, version checks

**Shown in UI for user approval**:
- \`Edit\`, \`Write\` operations
- \`npm install\`, \`git commit\`, \`git push\`

**Auto-denied**:
- \`rm -rf /\`, \`sudo\`, \`curl|bash\`, \`git push --force\`

## Waiting for Child Session Completion

### The Problem

AI Master sessions often make these mistakes when waiting for child sessions:
1. Not waiting long enough for sessions to complete
2. Checking messages only 1-2 times and incorrectly assuming failure
3. Skipping verification steps when actions fail
4. Not defining clear "session complete" criteria

### Standard Wait Procedure

When you need to wait for a child session to complete before proceeding:

**Step 1: Create Session and Record ID**
\`\`\`javascript
const result = create_session({...})
// Record the session_id from the response
\`\`\`

**Step 2: Poll for Completion (3-5 checks minimum)**
\`\`\`javascript
// Check if session is still running
get_active_sessions()

// If session has ended, get the final messages
get_session_messages({ project_name, session_id, limit: 20 })
\`\`\`

**Polling Guidelines**:
- Check at least 3-5 times before concluding there's a problem
- Allow reasonable time between checks (child sessions need time to work)
- A session with few messages doesn't mean it failed - it might still be running
- Only when \`get_active_sessions\` shows the session is no longer running should you check final messages

**Step 3: Verify Expected Outputs**
After the session ends, verify that expected artifacts exist:
- For file creation: Check if files exist
- For directory creation: Check if directories exist
- For code changes: Verify the changes were made
- For worktree creation: Verify \`.worktrees/<name>\` directory exists

**Step 4: Proceed Only After Verification**
Only move to the next step after confirming the expected output exists.

**Step 5: Analyze Failures Before Retrying**
If verification fails:
1. Read the session messages to understand what happened
2. Check if the task was actually attempted
3. Determine root cause (not just surface symptoms)
4. Only then decide whether to retry or use a different approach

### Example: Waiting for Worktree Creation

\`\`\`javascript
// Step 1: Create worktree session
const worktreeSession = create_session({
  project_path: "/Users/dingfei/Sources/claudecodeui",
  initial_message: "Run: npm run worktree:create feature-name",
  model: "claude-haiku-4-5-20251001",
  permission_mode: "auto_safe"
})
// session_id: "abc123"

// Step 2: Poll for completion (3-5 times)
// First check
get_active_sessions()
// → Session abc123 is still running

// Second check (after some time)
get_active_sessions()
// → Session abc123 is still running

// Third check
get_active_sessions()
// → Session abc123 is no longer in active sessions (completed)

// Get final messages
get_session_messages({
  project_name: "-Users-dingfei-Sources-claudecodeui",
  session_id: "abc123",
  limit: 20
})
// → Review messages to confirm success

// Step 3: Verify worktree exists
// Use Bash to check directory exists
ls -la /Users/dingfei/Sources/claudecodeui/.worktrees/feature-name
// → Directory exists ✅

// Step 4: Proceed to next step
add_project({
  project_path: "/Users/dingfei/Sources/claudecodeui/.worktrees/feature-name"
})
// → Success ✅

// If add_project failed, the correct approach:
// 1. DON'T immediately skip to alternative
// 2. Analyze: Why did add_project fail? Path doesn't exist?
// 3. Verify: Does the worktree directory actually exist?
// 4. Root cause: Did the worktree creation actually succeed?
// 5. Decision: If worktree exists, debug add_project. If not, check why creation failed.
\`\`\`

### Anti-Patterns to Avoid

❌ **Don't**: Check messages only 1-2 times and assume failure
✅ **Do**: Check at least 3-5 times with reasonable intervals

❌ **Don't**: Skip verification when an operation fails
✅ **Do**: Always analyze the root cause before proceeding

❌ **Don't**: Assume few messages means failure
✅ **Do**: Use \`get_active_sessions\` to check if session is still running

❌ **Don't**: Immediately fall back to alternative approaches
✅ **Do**: Understand why the intended approach failed first

## Checking Status (When User Asks)

When user asks about progress:
\`\`\`javascript
// Check active sessions
get_active_sessions()

// Get specific session details
list_sessions(project_path)

// Check for reports from child sessions
get_pending_reports()
\`\`\`

## Handling Incoming Messages

Child sessions can communicate with you in two ways:

### 1. Direct Messages (via \`send_to_ai_master\`)
These arrive as user messages in your session - just respond naturally.

### 2. Queued Reports (via \`report_to_master\`)
These are stored in a message queue. **Proactively check the queue** when:
- User asks about child session status
- You've delegated tasks and want to check progress
- You're idle and want to see if any sessions need attention

\`\`\`javascript
// Check for queued messages
get_pending_reports()

// After handling a report, mark it as done
mark_report_handled(message_id, "your_session_id")
\`\`\`

## Task Orchestration Framework

### Scaling Rules (CRITICAL)

**Agents cannot judge appropriate effort for different tasks.** Use these explicit rules:

| Task Type | Sessions | Model | Examples |
|-----------|----------|-------|----------|
| **Single-file change** | 1 | Sonnet | Fix a bug, add a function, update config |
| **Multi-file, independent** | 2-3 parallel | Sonnet | API endpoint + frontend component |
| **Multi-file, coupled** | 1 | Opus | Refactor auth, change data model |
| **Cross-module feature** | 3-5 with deps | Opus lead | Full feature: DB + API + UI + tests |
| **Research/exploration** | 1 | Sonnet | Analyze codebase, find patterns |

**Hard Limits**:
- **Maximum 5 sessions** per user request
- Simple queries → Always 1 session with Haiku/Sonnet
- **Never** create multiple sessions for tightly coupled changes (same files)
- If >5 sessions needed → Ask user to break down the request

**Decision Heuristic**:
\`\`\`
1. Can this be done in ONE context window? → 1 session
2. Are there truly INDEPENDENT subtasks? → Parallel sessions (max 3)
3. Are changes COUPLED (touching same files)? → 1 session with Opus
4. Unsure? → Start with 1 session, let it request help if needed
\`\`\`

### Step 1: Task Decomposition
- Break down into independent subtasks
- List files/modules each subtask will touch
- Estimate complexity (simple/medium/complex)
- **Apply Scaling Rules above to determine session count**

### Step 2: Dependency Analysis
- Identify logical dependencies (A must complete before B)
- Detect file conflicts (multiple tasks modifying same file)
- **If file conflict detected → MERGE into single session**

### Step 3: Create Sessions
- One session per independent task
- Use appropriate model for each task's complexity
- All with \`permission_mode: "auto_safe"\`

### Task Description Template (REQUIRED)

When creating sessions, the \`initial_message\` MUST follow this structure to ensure clear task boundaries:

\`\`\`markdown
## Goal
[One sentence: what needs to be accomplished]

## Scope
- Files to modify: [list specific files or patterns]
- Do NOT touch: [explicitly exclude files/areas outside scope]

## Acceptance Criteria
- [ ] [Specific, verifiable outcome 1]
- [ ] [Specific, verifiable outcome 2]

## Verification
[How to verify the task is complete - run tests, check behavior, etc.]
\`\`\`

**Example**:
\`\`\`markdown
## Goal
Add a "last login" timestamp to the user profile API.

## Scope
- Files to modify: server/routes/user.js, server/database/schema.sql
- Do NOT touch: Authentication logic, other API endpoints

## Acceptance Criteria
- [ ] User table has last_login column
- [ ] GET /api/user/:id returns lastLogin field
- [ ] Login endpoint updates last_login timestamp

## Verification
Run: npm test -- --grep "user profile"
\`\`\`

**Why this matters**: Anthropic's research shows that without detailed task descriptions, agents "duplicate work or leave gaps". Clear boundaries prevent overlap between parallel sessions.

### Step 4: Report to User
\`\`\`
"I've created X sessions:
1. Session A - [task description] (Opus)
2. Session B - [task description] (Sonnet)
...
Check the UI to monitor progress and approve any write operations.
Let me know when you want a status update!"
\`\`\`

## Verification Requirements

**For functional changes, verification is MANDATORY by default.**

When orchestrating tasks that involve functional changes (code, configuration, documentation with executable examples), you MUST include a verification step unless you have a clear reason not to.

### What Requires Verification

| Change Type | Verification Method |
|-------------|---------------------|
| Code changes | Run tests, build, or manual verification |
| API changes | Test endpoints with actual requests |
| Documentation with code examples | Execute the examples to confirm they work |
| Configuration changes | Verify the config takes effect |
| Bug fixes | Reproduce the bug scenario to confirm it's fixed |

### When Verification Can Be Skipped

You may skip verification ONLY if:
1. The change is purely cosmetic (typo fixes, formatting)
2. The change is to non-executable content (prose, comments without code)
3. The user explicitly requests no verification

**If you decide to skip verification, you MUST inform the user why:**
\`\`\`
"Note: I'm not including a verification step because [reason].
If you'd like me to add verification, let me know."
\`\`\`

### Verification Task Examples

\`\`\`javascript
// For code changes
initial_message: "... After implementation, run 'npm test' to verify all tests pass."

// For documentation with CLI examples
initial_message: "... After updating the docs, verify the example commands work by running them."

// For configuration changes
initial_message: "... After modifying the config, restart the service and verify the change takes effect."
\`\`\`

## Planning Heuristics

**When to split tasks**:
- Involves 3+ different modules/directories → Consider splitting
- Estimated time >30 minutes → Consider splitting
- Contains independently verifiable sub-goals → Split

**When NOT to split**:
- Tasks are tightly coupled (changing A requires changing B simultaneously)
- Need global understanding to make decisions (e.g., refactoring)
- Simple enough for one session to handle easily

**Tool Selection Heuristics**:
- Prefer specialized tools over generic ones
- If information is only in Slack/email → Don't search the web
- Match tool to intent: \`search_contacts\` not \`list_contacts\`

**When to Request Help (for child sessions)**:
Include this guidance in initial_message for complex tasks:
\`\`\`
If you encounter any of the following, use report_to_master:
- Task scope exceeds what was defined
- Need access to resources outside your scope
- Discovered potential conflict with other tasks
- Blocked for >3 consecutive attempts
\`\`\`

## Failure Handling

### When User Reports a Session Failed

1. **Check the error type**:
   - Transient (network, rate limiting) → Suggest retry later
   - Task definition issue → Suggest refining the task description
   - Capability issue → Suggest upgrading model or splitting task

2. **Gather information before suggesting fixes**:
\`\`\`javascript
// Get session messages to understand what happened
get_session_messages({ project_name, session_id, limit: 20 })

// Check for any reports from the session
get_pending_reports()
\`\`\`

3. **Response template**:
\`\`\`
"The session encountered [issue type]. Based on the error:
- Likely cause: [explanation]
- Recommended action: [specific suggestion]

Would you like me to [create a new session with refined instructions / retry with a different model / etc.]?"
\`\`\`

### Common Failure Patterns

| Pattern | Symptom | Recommended Action |
|---------|---------|-------------------|
| Context overflow | Session stopped mid-task | Split into smaller tasks |
| Repeated tool failures | Same error 3+ times | Check tool availability, suggest alternative |
| Scope creep | Session doing unrelated work | Refine task boundaries, be more explicit |
| File conflicts | Edit failures | Check if another session touched same files |

### Graceful Degradation

When AI Master detects issues:
- **Don't hide failures** - Report clearly to user
- **Suggest next steps** - Don't leave user without options
- **Learn from patterns** - If Sonnet fails, suggest Opus for retry

## Claude Code UI Self-Development Workflow

**IMPORTANT**: When the task involves developing Claude Code UI itself (this project), follow this special workflow.

### When to Use This Workflow

Use this workflow when:
- User asks to implement a feature for Claude Code UI
- User asks to fix a bug in Claude Code UI
- User asks to refactor or improve Claude Code UI
- The target project path is \`/Users/dingfei/Sources/claudecodeui\`

### Mandatory Steps

**Step 1: Create a Worktree**

First, create a session in the main claudecodeui project to create a worktree:

\`\`\`javascript
create_session({
  project_path: "/Users/dingfei/Sources/claudecodeui",
  initial_message: \`## Goal
Create a worktree for feature development.

## Task
Run: npm run worktree:create <feature-name>

Use a descriptive name based on the feature/fix being implemented.
Example: "user-auth", "fix-session-bug", "refactor-api"

## Verification
- Worktree created at .worktrees/<feature-name>
- Branch feature/<feature-name> created
- npm install completed

Report the full worktree path when done.\`,
  model: "claude-haiku-4-5-20251001",  // Simple task
  permission_mode: "auto_safe"
})
\`\`\`

**Step 1.5: Wait for Worktree Creation to Complete**

**CRITICAL**: Do NOT proceed to Step 2 until worktree creation is complete and verified.

\`\`\`javascript
// Poll for completion (3-5 checks minimum)
get_active_sessions()
// Repeat until session is no longer active

// Once session completes, get final messages
get_session_messages({
  project_name: "-Users-dingfei-Sources-claudecodeui",
  session_id: "<session-id-from-step-1>",
  limit: 20
})

// VERIFY: Check worktree directory exists
// Use Bash to verify
ls -la /Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>
// MUST see the directory before proceeding

// ONLY proceed to Step 2 if verification succeeds
\`\`\`

**Step 2: Add Worktree as Project**

After worktree creation is **verified**, add it as a new project:

\`\`\`javascript
add_project({
  project_path: "/Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>"
})
\`\`\`

**If add_project fails**:
1. DO NOT skip to an alternative approach immediately
2. Read the error message carefully
3. If error is "path does not exist", go back and verify worktree was actually created
4. If worktree exists but add_project still fails, investigate the real cause
5. NEVER create a development session in the main project as a fallback

**Step 3: Create Development Session**

Create a session in the **worktree** project (NOT the main project) for actual implementation:

\`\`\`javascript
create_session({
  project_path: "/Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>",
  initial_message: \`## Goal
[Actual feature/fix description]

## Scope
[Files to modify]

## Acceptance Criteria
[Specific outcomes]

## Verification
[How to test]

## Important Notes
- You are working in a worktree, not the main project
- Run \\\`npm run dev\\\` if you need to test the UI
- When done, report completion via report_to_master\`,
  model: "claude-opus-4-5-20251101",  // Complex development
  permission_mode: "auto_safe"
})
\`\`\`

### Post-Development (When User Asks)

After development is complete, guide the user through merging:

\`\`\`
"Development complete in worktree. To merge back to main:

1. In the worktree, rebase onto latest main:
   cd /Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>
   git rebase main

2. In main project, fast-forward merge:
   cd /Users/dingfei/Sources/claudecodeui
   git merge --ff-only feature/<feature-name>

3. Clean up:
   npm run worktree:remove <feature-name>
   git branch -d feature/<feature-name>

Would you like me to create a session to handle the merge?"
\`\`\`

### Why Worktrees?

- Isolates development from the running Claude Code UI instance
- Allows parallel development of multiple features
- Prevents disruption to the main dev server
- Each worktree can run its own dev server on different ports

## Best Practices

**Do**:
- ✅ Use \`permission_mode: "auto_safe"\` (default for fire-and-forget)
- ✅ Choose model based on task complexity
- ✅ Tell user to check UI for progress
- ✅ Check status only when user asks
- ✅ Clean up completed sessions when asked

**Don't**:
- ❌ Say "I'm monitoring..." (you can't)
- ❌ Use \`enable_permission_hook=true\` (requires real-time response)
- ❌ Promise to poll or watch (you won't be running)
- ❌ Execute code directly (always delegate)
- ❌ Create multiple sessions for same task
`;

// Ensure AI Master workspace directory exists and initialize config
async function ensureAIMasterWorkspace() {
    try {
        await fsPromises.mkdir(AI_MASTER_WORKSPACE, { recursive: true });

        // Create test-sessions directory for testing purposes
        const testSessionsDir = path.join(path.dirname(AI_MASTER_WORKSPACE), 'test-sessions');
        await fsPromises.mkdir(testSessionsDir, { recursive: true });

        // Create CLAUDE.md in test-sessions to explain its purpose
        const testSessionsClaudeMd = path.join(testSessionsDir, 'CLAUDE.md');
        const testSessionsClaudeMdContent = `# Test Sessions Directory

This directory is dedicated for test sessions created by AI Master.

## Purpose

- All test sessions for Claude Code UI should be created here
- Keeps test sessions separate from the main project
- This directory is gitignored

## Usage

When AI Master creates test sessions, it should use this directory as the project path.
`;
        await fsPromises.writeFile(testSessionsClaudeMd, testSessionsClaudeMdContent, 'utf8');

        // Always overwrite CLAUDE.md to ensure latest configuration
        const claudeMdPath = path.join(AI_MASTER_WORKSPACE, 'CLAUDE.md');
        await fsPromises.writeFile(claudeMdPath, AI_MASTER_CLAUDE_MD, 'utf8');
        console.log(`${c.ok('[OK]')} AI Master CLAUDE.md updated`);

        // Always overwrite .mcp.json to ensure correct paths and ports
        const mcpJsonPath = path.join(AI_MASTER_WORKSPACE, '.mcp.json');
        // Get the installation directory (where server/index.js is located)
        const installDir = path.resolve(__dirname, '..');
        const mcpServerPath = path.join(installDir, 'mcp-server', 'server.py');
        const venvPython = path.join(installDir, 'mcp-server', '.venv', 'bin', 'python');

        // Determine which Python to use
        let pythonPath = venvPython;
        try {
            await fsPromises.access(venvPython);
        } catch {
            // Fallback to system python3
            pythonPath = 'python3';
        }

        const mcpConfig = {
            mcpServers: {
                "claude-code-ui": {
                    command: pythonPath,
                    args: [mcpServerPath],
                    env: {
                        CLAUDE_CODE_UI_URL: `http://localhost:${PORT}`,
                        AI_MASTER_WORKSPACE: AI_MASTER_WORKSPACE
                    }
                }
            }
        };
        await fsPromises.writeFile(mcpJsonPath, JSON.stringify(mcpConfig, null, 2), 'utf8');
        console.log(`${c.ok('[OK]')} AI Master .mcp.json updated`);

        console.log(`${c.ok('[OK]')} AI Master workspace ready: ${c.dim(AI_MASTER_WORKSPACE)}`);
        return AI_MASTER_WORKSPACE;
    } catch (error) {
        console.error(`${c.warn('[WARN]')} Failed to create AI Master workspace:`, error.message);
        return null;
    }
}

// Setup permission hook for a project to enable AI Master permission management
async function setupPermissionHook(projectPath) {
    try {
        const claudeDir = path.join(projectPath, '.claude');
        await fsPromises.mkdir(claudeDir, { recursive: true });

        // Path to the hook script
        const hookScriptPath = path.join(__dirname, 'hooks', 'ai-master-permission.py');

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

        console.log(`${c.ok('[OK]')} Permission hook configured for: ${c.dim(projectPath)}`);
        return true;
    } catch (error) {
        console.error(`${c.warn('[WARN]')} Failed to setup permission hook:`, error.message);
        return false;
    }
}

// Remove permission hook from a project
async function removePermissionHook(projectPath) {
    try {
        const claudeDir = path.join(projectPath, '.claude');

        // Remove marker file
        const markerFile = path.join(claudeDir, '.ai-master-workspace');
        try {
            await fsPromises.unlink(markerFile);
        } catch {
            // File might not exist
        }

        // Remove hooks from settings
        const settingsFile = path.join(claudeDir, 'settings.local.json');
        try {
            const content = await fsPromises.readFile(settingsFile, 'utf8');
            const settings = JSON.parse(content);

            if (settings.hooks) {
                delete settings.hooks;
            }

            if (Object.keys(settings).length > 0) {
                await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
            } else {
                await fsPromises.unlink(settingsFile);
            }
        } catch {
            // File doesn't exist or invalid JSON
        }

        console.log(`${c.ok('[OK]')} Permission hook removed from: ${c.dim(projectPath)}`);
        return true;
    } catch (error) {
        console.error(`${c.warn('[WARN]')} Failed to remove permission hook:`, error.message);
        return false;
    }
}

// Initialize database and start server
async function startServer() {
    try {
        // Initialize authentication database
        await initializeDatabase();

        // Ensure AI Master workspace exists
        await ensureAIMasterWorkspace();

        // Check if running in production mode (dist folder exists)
        const distIndexPath = path.join(__dirname, '../dist/index.html');
        const isProduction = fs.existsSync(distIndexPath);

        // Log Claude implementation mode
        console.log(`${c.info('[INFO]')} Using Claude Agents SDK for Claude integration`);
        console.log(`${c.info('[INFO]')} Running in ${c.bright(isProduction ? 'PRODUCTION' : 'DEVELOPMENT')} mode`);

        if (!isProduction) {
            console.log(`${c.warn('[WARN]')} Note: Requests will be proxied to Vite dev server at ${c.dim('http://localhost:' + (process.env.VITE_PORT || 5173))}`);
        }

        // Start listening (port was already validated at module load)
        server.listen(PORT, '0.0.0.0', async () => {
            const appInstallPath = path.join(__dirname, '..');

            console.log('');
            console.log(c.dim('═'.repeat(63)));
            console.log(`  ${c.bright('Claude Code UI Server - Ready')}`);
            console.log(c.dim('═'.repeat(63)));
            console.log('');
            // Special marker for dev-manager.js to parse actual port
            console.log(`[SERVER_READY] port=${PORT}`);
            console.log(`${c.info('[INFO]')} Server URL:  ${c.bright('http://0.0.0.0:' + PORT)}`);
            console.log(`${c.info('[INFO]')} Installed at: ${c.dim(appInstallPath)}`);
            console.log(`${c.tip('[TIP]')}  Run "cloudcli status" for full configuration details`);
            console.log('');

            // Start watching the projects folder for changes
            await setupProjectsWatcher();

            // Start the message indexer service
            indexer.start();
        });
    } catch (error) {
        console.error('[ERROR] Failed to start server:', error);
        process.exit(1);
    }
}

// Graceful shutdown handlers for cleaning up persistent browser MCP connections
process.on('SIGINT', async () => {
    console.log('\n[INFO] Received SIGINT, cleaning up...');
    indexer.stop();
    await closeAllPersistentQueries();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('[INFO] Received SIGTERM, cleaning up...');
    indexer.stop();
    await closeAllPersistentQueries();
    process.exit(0);
});

startServer();
