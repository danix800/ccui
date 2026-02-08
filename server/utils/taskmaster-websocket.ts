/**
 * TASKMASTER WEBSOCKET UTILITIES
 * ==============================
 *
 * Utilities for broadcasting TaskMaster state changes via WebSocket.
 * Integrates with the existing WebSocket system to provide real-time updates.
 */

import { WebSocket } from 'ws';

// Type definitions
interface WebSocketServer {
  clients: Set<WebSocket>;
}

interface TaskMasterProjectUpdateMessage {
  type: 'taskmaster-project-updated';
  projectName: string;
  taskMasterData: any;
  timestamp: string;
}

interface TaskMasterTasksUpdateMessage {
  type: 'taskmaster-tasks-updated';
  projectName: string;
  tasksData: any;
  timestamp: string;
}

interface MCPStatusChangeMessage {
  type: 'taskmaster-mcp-status-changed';
  mcpStatus: any;
  timestamp: string;
}

interface TaskMasterUpdateMessage {
  type: 'taskmaster-update';
  updateType: string;
  data: any;
  timestamp: string;
}

/**
 * Broadcast TaskMaster project update to all connected clients
 * @param wss - WebSocket server instance
 * @param projectName - Name of the updated project
 * @param taskMasterData - Updated TaskMaster data
 */
export function broadcastTaskMasterProjectUpdate(
  wss: WebSocketServer,
  projectName: string,
  taskMasterData: any
): void {
    if (!wss || !projectName) {
        console.warn('TaskMaster WebSocket broadcast: Missing wss or projectName');
        return;
    }

    const message: TaskMasterProjectUpdateMessage = {
        type: 'taskmaster-project-updated',
        projectName,
        taskMasterData,
        timestamp: new Date().toISOString()
    };

    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(JSON.stringify(message));
            } catch (error) {
                console.error('Error sending TaskMaster project update:', error);
            }
        }
    });
}

/**
 * Broadcast TaskMaster tasks update for a specific project
 * @param wss - WebSocket server instance
 * @param projectName - Name of the project with updated tasks
 * @param tasksData - Updated tasks data
 */
export function broadcastTaskMasterTasksUpdate(
  wss: WebSocketServer,
  projectName: string,
  tasksData: any
): void {
    if (!wss || !projectName) {
        console.warn('TaskMaster WebSocket broadcast: Missing wss or projectName');
        return;
    }

    const message: TaskMasterTasksUpdateMessage = {
        type: 'taskmaster-tasks-updated',
        projectName,
        tasksData,
        timestamp: new Date().toISOString()
    };

    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(JSON.stringify(message));
            } catch (error) {
                console.error('Error sending TaskMaster tasks update:', error);
            }
        }
    });
}

/**
 * Broadcast MCP server status change
 * @param wss - WebSocket server instance
 * @param mcpStatus - Updated MCP server status
 */
export function broadcastMCPStatusChange(
  wss: WebSocketServer,
  mcpStatus: any
): void {
    if (!wss) {
        console.warn('TaskMaster WebSocket broadcast: Missing wss');
        return;
    }

    const message: MCPStatusChangeMessage = {
        type: 'taskmaster-mcp-status-changed',
        mcpStatus,
        timestamp: new Date().toISOString()
    };

    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(JSON.stringify(message));
            } catch (error) {
                console.error('Error sending TaskMaster MCP status update:', error);
            }
        }
    });
}

/**
 * Broadcast general TaskMaster update notification
 * @param wss - WebSocket server instance
 * @param updateType - Type of update (e.g., 'initialization', 'configuration')
 * @param data - Additional data about the update
 */
export function broadcastTaskMasterUpdate(
  wss: WebSocketServer,
  updateType: string,
  data: any = {}
): void {
    if (!wss || !updateType) {
        console.warn('TaskMaster WebSocket broadcast: Missing wss or updateType');
        return;
    }

    const message: TaskMasterUpdateMessage = {
        type: 'taskmaster-update',
        updateType,
        data,
        timestamp: new Date().toISOString()
    };

    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(JSON.stringify(message));
            } catch (error) {
                console.error('Error sending TaskMaster update:', error);
            }
        }
    });
}