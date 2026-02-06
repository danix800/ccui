/**
 * WebSocket Handler Module
 *
 * WebSocket server setup and connection handlers for chat and shell connections.
 */

import { WebSocketServer, WebSocket } from 'ws';
import os from 'os';
import pty from 'node-pty';
import { queryClaudeSDK, abortClaudeSDKSession, isClaudeSDKSessionActive, getActiveClaudeSDKSessions, resolveToolApproval } from '../claude-sdk.js';
import { spawnCursor, abortCursorSession, isCursorSessionActive, getActiveCursorSessions } from '../cursor-cli.js';
import { queryCodex, abortCodexSession, isCodexSessionActive, getActiveCodexSessions } from '../openai-codex.js';
import { authenticateWebSocket } from '../middleware/auth.js';
import { SESSION_STATUS } from './config.js';
import {
    getConnectedClients,
    getPtySessionsMap,
    getPtySessionTimeout,
    getWss,
    setWss
} from './shared-state.js';

/**
 * Helper function to detect session status from output
 */
export function detectSessionStatus(output, currentStatus) {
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
 */
export function getActiveSessions() {
    const ptySessionsMap = getPtySessionsMap();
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

/**
 * Broadcast session status to all connected WebSocket clients
 */
export function broadcastSessionStatus() {
    const wss = getWss();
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
    constructor(ws) {
        this.ws = ws;
        this.sessionId = null;
        this.isWebSocketWriter = true;  // Marker for transport detection
    }

    send(data) {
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

/**
 * Create and configure the WebSocket server
 */
export function createWebSocketServer(server) {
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

    setWss(wss);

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

    return wss;
}

/**
 * Handle chat WebSocket connections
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
            } else if (data.type === 'cursor-command') {
                console.log('[DEBUG] Cursor message:', data.command || '[Continue/Resume]');
                console.log('Project:', data.options?.cwd || 'Unknown');
                console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');
                console.log('Model:', data.options?.model || 'default');
                await spawnCursor(data.command, data.options, writer);
            } else if (data.type === 'codex-command') {
                console.log('[DEBUG] Codex message:', data.command || '[Continue/Resume]');
                console.log('Project:', data.options?.projectPath || data.options?.cwd || 'Unknown');
                console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');
                console.log('Model:', data.options?.model || 'default');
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
        console.log('Chat client disconnected');
        // Remove from connected clients
        connectedClients.delete(ws);
    });
}

/**
 * Handle shell WebSocket connections
 */
export function handleShellConnection(ws) {
    console.log('Shell client connected');
    const ptySessionsMap = getPtySessionsMap();
    const PTY_SESSION_TIMEOUT = getPtySessionTimeout();

    let shellProcess = null;
    let ptySessionKey = null;

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message);
            console.log('Shell message received:', data.type);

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
                        console.log('Cleaning up existing login session:', ptySessionKey);
                        if (oldSession.timeoutId) clearTimeout(oldSession.timeoutId);
                        if (oldSession.pty && oldSession.pty.kill) oldSession.pty.kill();
                        ptySessionsMap.delete(ptySessionKey);
                    }
                }

                const existingSession = isLoginCommand ? null : ptySessionsMap.get(ptySessionKey);
                if (existingSession) {
                    console.log('Reconnecting to existing PTY session:', ptySessionKey);
                    shellProcess = existingSession.pty;

                    clearTimeout(existingSession.timeoutId);

                    ws.send(JSON.stringify({
                        type: 'output',
                        data: `\x1b[36m[Reconnected to existing session]\x1b[0m\r\n`
                    }));

                    if (existingSession.buffer && existingSession.buffer.length > 0) {
                        console.log(`Sending ${existingSession.buffer.length} buffered messages`);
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
                console.log('Session info:', hasSession ? `Resume session ${sessionId}` : (isPlainShell ? 'Plain shell mode' : 'New session'));
                console.log('Provider:', isPlainShell ? 'plain-shell' : provider);
                if (initialCommand) {
                    console.log('Initial command:', initialCommand);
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

                    console.log('Executing shell command:', useInteractiveShell ? '(interactive shell)' : shellCommand);

                    // Use terminal dimensions from client if provided, otherwise use defaults
                    const termCols = data.cols || 80;
                    const termRows = data.rows || 24;
                    console.log('Using terminal dimensions:', termCols, 'x', termRows);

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

                    console.log('Shell process started with PTY, PID:', shellProcess.pid);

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
                    shellProcess.onData((outputData) => {
                        const session = ptySessionsMap.get(ptySessionKey);
                        if (!session) return;

                        // Update session status based on output
                        const newStatus = detectSessionStatus(outputData, session.status);
                        if (newStatus !== session.status) {
                            session.status = newStatus;
                            // Broadcast status change to all connected clients
                            broadcastSessionStatus();
                        }
                        session.lastActivity = Date.now();

                        if (session.buffer.length < 5000) {
                            session.buffer.push(outputData);
                        } else {
                            session.buffer.shift();
                            session.buffer.push(outputData);
                        }

                        if (session.ws && session.ws.readyState === WebSocket.OPEN) {
                            let processedOutput = outputData;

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
                                while ((match = pattern.exec(outputData)) !== null) {
                                    const url = match[1];
                                    console.log('[DEBUG] Detected URL for opening:', url);

                                    // Send URL opening message to client
                                    session.ws.send(JSON.stringify({
                                        type: 'url_open',
                                        url: url
                                    }));

                                    // Replace the OPEN_URL pattern with a user-friendly message
                                    if (pattern.source.includes('OPEN_URL')) {
                                        processedOutput = processedOutput.replace(match[0], `[INFO] Opening in browser: ${url}`);
                                    }
                                }
                            });

                            // Send regular output
                            session.ws.send(JSON.stringify({
                                type: 'output',
                                data: processedOutput
                            }));
                        }
                    });

                    // Handle process exit
                    shellProcess.onExit((exitCode) => {
                        console.log('Shell process exited with code:', exitCode.exitCode, 'signal:', exitCode.signal);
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
        console.log('Shell client disconnected');

        if (ptySessionKey) {
            const session = ptySessionsMap.get(ptySessionKey);
            if (session) {
                console.log('PTY session kept alive, will timeout in 30 minutes:', ptySessionKey);
                session.ws = null;

                session.timeoutId = setTimeout(() => {
                    console.log('PTY session timeout, killing process:', ptySessionKey);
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
