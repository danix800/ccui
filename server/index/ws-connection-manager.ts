/**
 * WebSocket Connection Manager
 *
 * Handles WebSocket server creation, connection lifecycle management,
 * session status tracking, and broadcasting utilities.
 */

import { WebSocketServer, WebSocket } from 'ws';
import { Server as HttpServer, IncomingMessage } from 'http';
import { authenticateWebSocket } from '../middleware/auth.js';
import { SESSION_STATUS } from './config.js';
import {
    getConnectedClients,
    getPtySessionsMap,
    getWss,
    setWss
} from './shared-state.js';

interface User {
    id: string | number;
    username: string;
}

interface AuthenticatedRequest extends IncomingMessage {
    user?: User;
}

interface SessionInfo {
    key: string;
    projectPath: string;
    sessionId: string;
    status: string;
    lastActivity: number;
    exitCode?: number;
}

interface PtySession {
    projectPath: string;
    sessionId: string;
    status: string;
    lastActivity: number;
    exitCode?: number;
}

interface VerifyClientInfo {
    req: AuthenticatedRequest;
    origin?: string;
    secure?: boolean;
}

interface WebSocketData {
    type: string;
    [key: string]: any;
}

/**
 * Helper function to detect session status from output
 * @param output - The output to analyze
 * @param currentStatus - The current session status
 * @returns The detected session status
 */
export function detectSessionStatus(output: string, currentStatus: string): string {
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

/**
 * Get active PTY sessions info for API/broadcast
 * @returns Array of session info objects
 */
export function getActiveSessions(): SessionInfo[] {
    const ptySessionsMap = getPtySessionsMap();
    const sessions: SessionInfo[] = [];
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

/**
 * Broadcast session status to all connected WebSocket clients
 */
export function broadcastSessionStatus(): void {
    const wss = getWss();
    if (!wss) return;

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

/**
 * WebSocket Writer - Wrapper for WebSocket to match SSEStreamWriter interface
 * Broadcasts session-related messages to all connected clients for multi-window support
 */
export class WebSocketWriter {
    private ws: WebSocket;
    private sessionId: string | null = null;
    public readonly isWebSocketWriter = true; // Marker for transport detection

    /**
     * @param ws - The WebSocket connection
     */
    constructor(ws: WebSocket) {
        this.ws = ws;
    }

    /**
     * Send data to connected clients
     * @param data - The data to send
     */
    send(data: WebSocketData): void {
        const connectedClients = getConnectedClients();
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
                if (client.readyState === WebSocket.OPEN) {
                    client.send(message);
                }
            });
        } else {
            // Send only to the originating client
            if (this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(message);
            }
        }
    }

    /**
     * Set the session ID for this writer
     * @param sessionId - The session ID
     */
    setSessionId(sessionId: string): void {
        this.sessionId = sessionId;
    }

    /**
     * Get the session ID for this writer
     * @returns The session ID
     */
    getSessionId(): string | null {
        return this.sessionId;
    }
}

/**
 * Create and configure the WebSocket server
 * @param server - The HTTP server to attach to
 * @param handleChatConnection - Handler for chat connections
 * @param handleShellConnection - Handler for shell connections
 * @returns The configured WebSocket server
 */
export function createWebSocketServer(
    server: HttpServer,
    handleChatConnection: (ws: WebSocket) => void,
    handleShellConnection: (ws: WebSocket) => void
): WebSocketServer {
    const wss = new WebSocketServer({
        server,
        verifyClient: (info: VerifyClientInfo): boolean => {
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
            const url = new URL(info.req.url!, 'http://localhost');
            const token = url.searchParams.get('token') ||
                info.req.headers.authorization?.split(' ')[1];

            // Verify token
            const user = authenticateWebSocket(token || null);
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

    setWss(wss);

    // WebSocket connection handler that routes based on URL path
    wss.on('connection', (ws: WebSocket, request: AuthenticatedRequest) => {
        const url = request.url;
        console.log('[INFO] Client connected to:', url);

        // Parse URL to get pathname without query parameters
        const urlObj = new URL(url!, 'http://localhost');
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

    return wss;
}