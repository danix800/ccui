/**
 * WebSocket Chat Handler
 *
 * Handles chat WebSocket connections for Claude, Cursor, and Codex interactions.
 * Processes commands, manages sessions, and handles permission requests.
 */

import { queryClaudeSDK, abortClaudeSDKSession, isClaudeSDKSessionActive, getActiveClaudeSDKSessions, resolveToolApproval } from '../claude-sdk.js';
import { spawnCursor, abortCursorSession, isCursorSessionActive, getActiveCursorSessions } from '../cursor-cli.js';
import { queryCodex, abortCodexSession, isCodexSessionActive, getActiveCodexSessions } from '../openai-codex.js';
import { getConnectedClients } from './shared-state.js';
import { WebSocketWriter } from './ws-connection-manager.js';

/**
 * Handle chat WebSocket connections
 * @param {WebSocket} ws - The WebSocket connection
 */
export function handleChatConnection(ws) {
    console.log('[INFO] Chat WebSocket connected');

    const connectedClients = getConnectedClients();
    // Add to connected clients for project updates
    connectedClients.add(ws);

    // Wrap WebSocket with writer for consistent interface with SSEStreamWriter
    const writer = new WebSocketWriter(ws);

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message);

            if (data.type === 'claude-command') {
                await handleClaudeCommand(data, writer, connectedClients);
            } else if (data.type === 'cursor-command') {
                await handleCursorCommand(data, writer);
            } else if (data.type === 'codex-command') {
                await handleCodexCommand(data, writer);
            } else if (data.type === 'cursor-resume') {
                await handleCursorResume(data, writer);
            } else if (data.type === 'abort-session') {
                await handleAbortSession(data, writer);
            } else if (data.type === 'claude-permission-response') {
                handlePermissionResponse(data);
            } else if (data.type === 'cursor-abort') {
                handleCursorAbort(data, writer);
            } else if (data.type === 'check-session-status') {
                handleCheckSessionStatus(data, writer);
            } else if (data.type === 'get-active-sessions') {
                handleGetActiveSessions(writer);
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
        console.log('Chat client disconnected');
        // Remove from connected clients
        connectedClients.delete(ws);
    });
}

/**
 * Handle Claude command messages
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 * @param {Set} connectedClients - Connected clients set
 */
async function handleClaudeCommand(data, writer, connectedClients) {
    console.log('[DEBUG] User message:', data.command || '[Continue/Resume]');
    console.log('Project:', data.options?.projectPath || 'Unknown');
    console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');

    // Broadcast user message to all connected clients for multi-panel sync
    // This ensures observer panels (both in same tab and different windows) see the user's message
    if (data.command && data.options?.sessionId) {
        const userMessage = {
            type: 'user-message',
            sessionId: data.options.sessionId,
            content: data.command,
            timestamp: Date.now()
        };
        const messageStr = JSON.stringify(userMessage);
        // Broadcast to ALL clients including sender (for same-tab split panels)
        connectedClients.forEach(client => {
            if (client.readyState === 1) {
                client.send(messageStr);
            }
        });
    }

    // Use Claude Agents SDK
    await queryClaudeSDK(data.command, data.options, writer);
}

/**
 * Handle Cursor command messages
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
async function handleCursorCommand(data, writer) {
    console.log('[DEBUG] Cursor message:', data.command || '[Continue/Resume]');
    console.log('Project:', data.options?.cwd || 'Unknown');
    console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');
    console.log('Model:', data.options?.model || 'default');
    await spawnCursor(data.command, data.options, writer);
}

/**
 * Handle Codex command messages
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
async function handleCodexCommand(data, writer) {
    console.log('[DEBUG] Codex message:', data.command || '[Continue/Resume]');
    console.log('Project:', data.options?.projectPath || data.options?.cwd || 'Unknown');
    console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');
    console.log('Model:', data.options?.model || 'default');
    await queryCodex(data.command, data.options, writer);
}

/**
 * Handle Cursor resume (backward compatibility)
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
async function handleCursorResume(data, writer) {
    console.log('[DEBUG] Cursor resume session (compat):', data.sessionId);
    await spawnCursor('', {
        sessionId: data.sessionId,
        resume: true,
        cwd: data.options?.cwd
    }, writer);
}

/**
 * Handle session abort requests
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
async function handleAbortSession(data, writer) {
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
}

/**
 * Handle permission response from UI
 * @param {Object} data - The message data
 */
function handlePermissionResponse(data) {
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
}

/**
 * Handle Cursor abort requests
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
function handleCursorAbort(data, writer) {
    console.log('[DEBUG] Abort Cursor session:', data.sessionId);
    const success = abortCursorSession(data.sessionId);
    writer.send({
        type: 'session-aborted',
        sessionId: data.sessionId,
        provider: 'cursor',
        success
    });
}

/**
 * Handle session status check requests
 * @param {Object} data - The message data
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
function handleCheckSessionStatus(data, writer) {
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
}

/**
 * Handle get active sessions requests
 * @param {WebSocketWriter} writer - The WebSocket writer
 */
function handleGetActiveSessions(writer) {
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
