/**
 * WebSocket Shell Handler
 *
 * Handles shell/terminal WebSocket connections using node-pty.
 * Supports Claude CLI, Cursor CLI, and plain shell modes.
 */

import os from 'os';
import pty from 'node-pty';
import { WebSocket } from 'ws';
import { SESSION_STATUS } from './config.js';
import {
    getPtySessionsMap,
    getPtySessionTimeout
} from './shared-state.js';
import {
    prepareShellCommand,
    setupShellProcessHandlers,
    handleShellInput,
    handleShellResize
} from './ws-shell-utils.js';

/**
 * Handle shell WebSocket connections
 * @param {WebSocket} ws - The WebSocket connection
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
                const result = handleInit(data, ws, ptySessionsMap, PTY_SESSION_TIMEOUT);
                if (result) {
                    ptySessionKey = result.key;
                    shellProcess = result.process;
                }
            } else if (data.type === 'input') {
                handleShellInput(data, shellProcess);
            } else if (data.type === 'resize') {
                handleShellResize(data, shellProcess);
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

/**
 * Handle shell initialization
 * @param {Object} data - The init message data
 * @param {WebSocket} ws - The WebSocket connection
 * @param {Map} ptySessionsMap - The PTY sessions map
 * @param {number} PTY_SESSION_TIMEOUT - Session timeout in ms
 * @returns {Object|null} Session key and process, or null if reconnecting
 */
function handleInit(data, ws, ptySessionsMap, PTY_SESSION_TIMEOUT) {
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
    const ptySessionKey = `${projectPath}_${sessionId || 'default'}${sessionSuffix}`;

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
        return reconnectToSession(existingSession, ws, ptySessionKey);
    }

    // Start new session
    return startNewSession(data, ws, ptySessionsMap, ptySessionKey, projectPath, sessionId, hasSession, provider, initialCommand, isPlainShell);
}

/**
 * Reconnect to an existing PTY session
 * @param {Object} existingSession - The existing session
 * @param {WebSocket} ws - The WebSocket connection
 * @param {string} ptySessionKey - The session key
 * @returns {Object} Session key and process
 */
function reconnectToSession(existingSession, ws, ptySessionKey) {
    console.log('Reconnecting to existing PTY session:', ptySessionKey);
    const shellProcess = existingSession.pty;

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
    return { key: ptySessionKey, process: shellProcess };
}

/**
 * Start a new PTY session
 * @param {Object} data - The init message data
 * @param {WebSocket} ws - The WebSocket connection
 * @param {Map} ptySessionsMap - The PTY sessions map
 * @param {string} ptySessionKey - The session key
 * @param {string} projectPath - The project path
 * @param {string} sessionId - The session ID
 * @param {boolean} hasSession - Whether resuming a session
 * @param {string} provider - The CLI provider
 * @param {string} initialCommand - Optional initial command
 * @param {boolean} isPlainShell - Whether this is plain shell mode
 * @returns {Object|null} Session key and process, or null on error
 */
function startNewSession(data, ws, ptySessionsMap, ptySessionKey, projectPath, sessionId, hasSession, provider, initialCommand, isPlainShell) {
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
        const { shell, shellArgs, shellCwd } = prepareShellCommand(projectPath, sessionId, hasSession, provider, initialCommand, isPlainShell);

        // Use terminal dimensions from client if provided, otherwise use defaults
        const termCols = data.cols || 80;
        const termRows = data.rows || 24;
        console.log('Using terminal dimensions:', termCols, 'x', termRows);

        const shellProcess = pty.spawn(shell, shellArgs, {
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

        setupShellProcessHandlers(shellProcess, ptySessionKey, ptySessionsMap);

        return { key: ptySessionKey, process: shellProcess };

    } catch (spawnError) {
        console.error('[ERROR] Error spawning process:', spawnError);
        ws.send(JSON.stringify({
            type: 'output',
            data: `\r\n\x1b[31mError: ${spawnError.message}\x1b[0m\r\n`
        }));
        return null;
    }
}
