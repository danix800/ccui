/**
 * God Mode WebSocket Handler
 *
 * Handles WebSocket messages for God Mode task orchestration
 * Provides real-time communication between God Mode dashboard and backend services
 */

const { getActiveClaudeSDKSessions, sendMessageToSession } = require('./claude-sdk');
const { getActiveCursorSessions } = require('./cursor-service');
const { getActiveCodexSessions } = require('./codex-service');

// Store active God Mode connections
const godModeConnections = new Map();

// Store task execution state
const taskExecutionState = new Map();

/**
 * Initialize God Mode WebSocket handler
 * @param {WebSocket} ws - WebSocket connection
 * @param {Object} user - Authenticated user
 */
function initializeGodModeHandler(ws, user) {
    const connectionId = `godmode-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    godModeConnections.set(connectionId, {
        ws,
        user,
        subscribedSessions: new Set(),
        activeTasks: new Map()
    });

    console.log(`[GodMode] Connection established: ${connectionId}`);

    // Send initial connection confirmation
    sendToConnection(connectionId, {
        type: 'godmode_connected',
        connectionId,
        timestamp: Date.now()
    });

    return connectionId;
}

/**
 * Handle God Mode specific messages
 * @param {string} connectionId - Connection identifier
 * @param {Object} message - Incoming message
 */
async function handleGodModeMessage(connectionId, message) {
    const connection = godModeConnections.get(connectionId);
    if (!connection) {
        console.error(`[GodMode] Connection not found: ${connectionId}`);
        return;
    }

    try {
        switch (message.type) {
            case 'godmode_subscribe_sessions':
                await handleSubscribeSessions(connectionId, message);
                break;

            case 'godmode_execute_task':
                await handleExecuteTask(connectionId, message);
                break;

            case 'godmode_cancel_task':
                await handleCancelTask(connectionId, message);
                break;

            case 'godmode_get_session_details':
                await handleGetSessionDetails(connectionId, message);
                break;

            case 'godmode_broadcast_command':
                await handleBroadcastCommand(connectionId, message);
                break;

            case 'godmode_get_metrics':
                await handleGetMetrics(connectionId, message);
                break;

            default:
                console.log(`[GodMode] Unknown message type: ${message.type}`);
        }
    } catch (error) {
        console.error(`[GodMode] Error handling message:`, error);
        sendToConnection(connectionId, {
            type: 'godmode_error',
            error: error.message,
            originalMessage: message,
            timestamp: Date.now()
        });
    }
}

/**
 * Subscribe to session updates
 */
async function handleSubscribeSessions(connectionId, message) {
    const connection = godModeConnections.get(connectionId);
    const { sessionIds = [] } = message;

    // Subscribe to specified sessions or all sessions
    if (sessionIds.length > 0) {
        sessionIds.forEach(id => connection.subscribedSessions.add(id));
    } else {
        // Subscribe to all sessions
        const allSessions = await getAllActiveSessions();
        allSessions.forEach(session => {
            connection.subscribedSessions.add(session.sessionId);
        });
    }

    // Send current session states
    const sessions = await getSessionStates(Array.from(connection.subscribedSessions));
    sendToConnection(connectionId, {
        type: 'godmode_sessions_update',
        sessions,
        timestamp: Date.now()
    });
}

/**
 * Execute a task on a specific session
 */
async function handleExecuteTask(connectionId, message) {
    const { sessionId, task, taskId, priority = 'normal' } = message;

    if (!sessionId || !task) {
        throw new Error('sessionId and task are required');
    }

    const executionId = taskId || `task-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // Store task execution state
    taskExecutionState.set(executionId, {
        connectionId,
        sessionId,
        task,
        priority,
        status: 'queued',
        startTime: Date.now(),
        logs: []
    });

    // Update connection's active tasks
    const connection = godModeConnections.get(connectionId);
    connection.activeTasks.set(executionId, { sessionId, task });

    // Send task queued confirmation
    sendToConnection(connectionId, {
        type: 'godmode_task_queued',
        executionId,
        sessionId,
        task,
        timestamp: Date.now()
    });

    // Execute the task
    try {
        await executeTaskOnSession(executionId, sessionId, task, connectionId);
    } catch (error) {
        handleTaskError(executionId, error);
    }
}

/**
 * Execute task on the specified session
 */
async function executeTaskOnSession(executionId, sessionId, task, connectionId) {
    const taskState = taskExecutionState.get(executionId);

    // Update task status
    taskState.status = 'executing';
    taskState.executionStartTime = Date.now();

    // Send execution started notification
    sendToConnection(connectionId, {
        type: 'godmode_task_started',
        executionId,
        sessionId,
        timestamp: Date.now()
    });

    try {
        // Check if session exists and is available
        const sessionInfo = await getSessionInfo(sessionId);

        if (!sessionInfo) {
            throw new Error(`Session ${sessionId} not found`);
        }

        if (sessionInfo.status === 'thinking' || sessionInfo.status === 'processing') {
            // Session is busy, queue the task
            taskState.status = 'waiting';
            sendToConnection(connectionId, {
                type: 'godmode_task_waiting',
                executionId,
                reason: 'Session is busy',
                timestamp: Date.now()
            });

            // Wait for session to become available
            await waitForSessionAvailable(sessionId, 30000); // 30 second timeout
        }

        // Send the task to the session
        const result = await sendTaskToSession(sessionId, task);

        // Update task state
        taskState.status = 'completed';
        taskState.result = result;
        taskState.completionTime = Date.now();
        taskState.duration = taskState.completionTime - taskState.executionStartTime;

        // Send completion notification
        sendToConnection(connectionId, {
            type: 'godmode_task_completed',
            executionId,
            sessionId,
            result,
            duration: taskState.duration,
            timestamp: Date.now()
        });

        // Clean up task state after a delay
        setTimeout(() => {
            taskExecutionState.delete(executionId);
            const connection = godModeConnections.get(connectionId);
            if (connection) {
                connection.activeTasks.delete(executionId);
            }
        }, 60000); // Keep for 1 minute for reference

    } catch (error) {
        handleTaskError(executionId, error);
    }
}

/**
 * Handle task execution error
 */
function handleTaskError(executionId, error) {
    const taskState = taskExecutionState.get(executionId);
    if (!taskState) return;

    taskState.status = 'error';
    taskState.error = error.message;
    taskState.errorTime = Date.now();

    const connection = godModeConnections.get(taskState.connectionId);
    if (connection) {
        sendToConnection(taskState.connectionId, {
            type: 'godmode_task_error',
            executionId,
            sessionId: taskState.sessionId,
            error: error.message,
            timestamp: Date.now()
        });
    }
}

/**
 * Cancel a running task
 */
async function handleCancelTask(connectionId, message) {
    const { executionId } = message;

    const taskState = taskExecutionState.get(executionId);
    if (!taskState) {
        throw new Error(`Task ${executionId} not found`);
    }

    if (taskState.status === 'completed' || taskState.status === 'error') {
        throw new Error(`Task ${executionId} is already ${taskState.status}`);
    }

    // Update task state
    taskState.status = 'cancelled';
    taskState.cancelTime = Date.now();

    // Send cancellation notification
    sendToConnection(connectionId, {
        type: 'godmode_task_cancelled',
        executionId,
        timestamp: Date.now()
    });

    // Clean up
    taskExecutionState.delete(executionId);
    const connection = godModeConnections.get(connectionId);
    if (connection) {
        connection.activeTasks.delete(executionId);
    }
}

/**
 * Get detailed information about a session
 */
async function handleGetSessionDetails(connectionId, message) {
    const { sessionId } = message;

    const details = await getSessionInfo(sessionId);

    sendToConnection(connectionId, {
        type: 'godmode_session_details',
        sessionId,
        details,
        timestamp: Date.now()
    });
}

/**
 * Broadcast a command to multiple sessions
 */
async function handleBroadcastCommand(connectionId, message) {
    const { sessionIds, command } = message;

    if (!command) {
        throw new Error('Command is required for broadcast');
    }

    const results = [];
    const errors = [];

    for (const sessionId of sessionIds) {
        try {
            const result = await sendTaskToSession(sessionId, command);
            results.push({ sessionId, success: true, result });
        } catch (error) {
            errors.push({ sessionId, success: false, error: error.message });
        }
    }

    sendToConnection(connectionId, {
        type: 'godmode_broadcast_complete',
        command,
        results,
        errors,
        timestamp: Date.now()
    });
}

/**
 * Get performance metrics for sessions
 */
async function handleGetMetrics(connectionId, message) {
    const { sessionIds = [], timeRange = 3600000 } = message; // Default 1 hour

    const metrics = {};

    for (const sessionId of sessionIds) {
        metrics[sessionId] = await calculateSessionMetrics(sessionId, timeRange);
    }

    sendToConnection(connectionId, {
        type: 'godmode_metrics',
        metrics,
        timeRange,
        timestamp: Date.now()
    });
}

/**
 * Calculate metrics for a session
 */
async function calculateSessionMetrics(sessionId, timeRange) {
    const now = Date.now();
    const startTime = now - timeRange;

    // Get tasks executed in the time range
    const tasks = Array.from(taskExecutionState.values()).filter(
        task => task.sessionId === sessionId &&
                task.startTime >= startTime &&
                task.status === 'completed'
    );

    const totalTasks = tasks.length;
    const avgDuration = totalTasks > 0
        ? tasks.reduce((sum, task) => sum + (task.duration || 0), 0) / totalTasks
        : 0;

    const errors = Array.from(taskExecutionState.values()).filter(
        task => task.sessionId === sessionId &&
                task.startTime >= startTime &&
                task.status === 'error'
    ).length;

    return {
        totalTasks,
        completedTasks: totalTasks,
        errorCount: errors,
        avgProcessingTime: avgDuration,
        successRate: totalTasks > 0 ? ((totalTasks - errors) / totalTasks) * 100 : 100,
        lastActive: Date.now()
    };
}

/**
 * Get all active sessions across different providers
 */
async function getAllActiveSessions() {
    const claudeSessions = getActiveClaudeSDKSessions();
    const cursorSessions = getActiveCursorSessions();
    const codexSessions = getActiveCodexSessions();

    return [
        ...claudeSessions.map(s => ({ ...s, provider: 'claude' })),
        ...cursorSessions.map(s => ({ ...s, provider: 'cursor' })),
        ...codexSessions.map(s => ({ ...s, provider: 'codex' }))
    ];
}

/**
 * Get current states of specified sessions
 */
async function getSessionStates(sessionIds) {
    const allSessions = await getAllActiveSessions();
    return allSessions.filter(s => sessionIds.includes(s.sessionId));
}

/**
 * Get information about a specific session
 */
async function getSessionInfo(sessionId) {
    const allSessions = await getAllActiveSessions();
    return allSessions.find(s => s.sessionId === sessionId);
}

/**
 * Wait for a session to become available
 */
async function waitForSessionAvailable(sessionId, timeout = 30000) {
    const startTime = Date.now();

    return new Promise((resolve, reject) => {
        const checkInterval = setInterval(async () => {
            const sessionInfo = await getSessionInfo(sessionId);

            if (!sessionInfo) {
                clearInterval(checkInterval);
                reject(new Error(`Session ${sessionId} no longer exists`));
                return;
            }

            if (sessionInfo.status === 'idle' || sessionInfo.status === 'waiting') {
                clearInterval(checkInterval);
                resolve();
                return;
            }

            if (Date.now() - startTime > timeout) {
                clearInterval(checkInterval);
                reject(new Error(`Timeout waiting for session ${sessionId} to become available`));
            }
        }, 1000); // Check every second
    });
}

/**
 * Send task to a specific session (placeholder - implement based on provider)
 */
async function sendTaskToSession(sessionId, task) {
    const sessionInfo = await getSessionInfo(sessionId);

    if (!sessionInfo) {
        throw new Error(`Session ${sessionId} not found`);
    }

    // Route to appropriate provider
    switch (sessionInfo.provider) {
        case 'claude':
            return await sendMessageToSession(sessionId, task);
        case 'cursor':
            // Implement cursor task execution
            throw new Error('Cursor task execution not yet implemented');
        case 'codex':
            // Implement codex task execution
            throw new Error('Codex task execution not yet implemented');
        default:
            throw new Error(`Unknown provider: ${sessionInfo.provider}`);
    }
}

/**
 * Send message to a specific connection
 */
function sendToConnection(connectionId, message) {
    const connection = godModeConnections.get(connectionId);
    if (connection && connection.ws.readyState === 1) { // WebSocket.OPEN
        connection.ws.send(JSON.stringify(message));
    }
}

/**
 * Broadcast session update to all subscribed God Mode connections
 */
function broadcastSessionUpdate(sessionId, update) {
    godModeConnections.forEach((connection, connectionId) => {
        if (connection.subscribedSessions.has(sessionId)) {
            sendToConnection(connectionId, {
                type: 'godmode_session_update',
                sessionId,
                update,
                timestamp: Date.now()
            });
        }
    });
}

/**
 * Clean up God Mode connection
 */
function cleanupGodModeConnection(connectionId) {
    const connection = godModeConnections.get(connectionId);
    if (!connection) return;

    // Cancel any active tasks
    connection.activeTasks.forEach((task, executionId) => {
        const taskState = taskExecutionState.get(executionId);
        if (taskState && (taskState.status === 'queued' || taskState.status === 'executing')) {
            taskState.status = 'cancelled';
            taskState.cancelReason = 'Connection closed';
        }
    });

    godModeConnections.delete(connectionId);
    console.log(`[GodMode] Connection closed: ${connectionId}`);
}

module.exports = {
    initializeGodModeHandler,
    handleGodModeMessage,
    broadcastSessionUpdate,
    cleanupGodModeConnection,
    getAllActiveSessions,
    getSessionInfo
};