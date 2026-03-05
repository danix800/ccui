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
import { getPtySessionsMap, getPtySessionTimeout } from './shared-state.js';
import {
  prepareShellCommand,
  type ShellSession,
  setupShellProcessHandlers,
  handleShellInput,
  handleShellResize,
} from './ws-shell-utils.js';

import type { PtySessionInfo } from './shared-state.js';
import type { UnknownRecord } from '../utils/unknown-record.js';
import type { IPty } from 'node-pty';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

function isShellSession(value: unknown): value is ShellSession {
  if (!isRecord(value)) return false;
  return (
    typeof value.status === 'string' &&
    typeof value.lastActivity === 'number' &&
    Array.isArray(value.buffer)
  );
}

function hasPty(value: ShellSession): value is ShellSession & { pty: IPty } {
  return typeof value.pty === 'object' && value.pty !== null;
}

interface InitData {
  projectPath?: string;
  sessionId?: string;
  hasSession?: boolean;
  provider?: string;
  initialCommand?: string;
  isPlainShell?: boolean;
  cols?: number;
  rows?: number;
}

type ShellWsInitMessage = InitData & { type: 'init' };
type ShellWsInputMessage = { type: 'input'; data?: string };
type ShellWsResizeMessage = { type: 'resize'; cols?: number; rows?: number };

type ShellWsMessage = ShellWsInitMessage | ShellWsInputMessage | ShellWsResizeMessage;

function parseShellWsMessage(value: unknown): ShellWsMessage | null {
  if (!isRecord(value)) return null;
  const type = value.type;
  if (type !== 'init' && type !== 'input' && type !== 'resize') return null;

  if (type === 'init') {
    return {
      type,
      projectPath: typeof value.projectPath === 'string' ? value.projectPath : undefined,
      sessionId: typeof value.sessionId === 'string' ? value.sessionId : undefined,
      hasSession: typeof value.hasSession === 'boolean' ? value.hasSession : undefined,
      provider: typeof value.provider === 'string' ? value.provider : undefined,
      initialCommand: typeof value.initialCommand === 'string' ? value.initialCommand : undefined,
      isPlainShell: typeof value.isPlainShell === 'boolean' ? value.isPlainShell : undefined,
      cols: typeof value.cols === 'number' ? value.cols : undefined,
      rows: typeof value.rows === 'number' ? value.rows : undefined,
    };
  }

  if (type === 'input') {
    return { type, data: typeof value.data === 'string' ? value.data : undefined };
  }

  return {
    type,
    cols: typeof value.cols === 'number' ? value.cols : undefined,
    rows: typeof value.rows === 'number' ? value.rows : undefined,
  };
}

type PtySession = ShellSession & {
  pty: IPty;
  projectPath: string;
  sessionId: string;
  buffer: string[];
  status: string;
  lastActivity: number;
  ws: WebSocket | null;
  timeoutId: NodeJS.Timeout | null;
};

function isPtySession(value: unknown): value is PtySession {
  if (!isRecord(value)) return false;
  const ptyCandidate = value.pty;
  const wsCandidate = value.ws;
  const timeoutIdCandidate = value.timeoutId;

  return (
    typeof value.projectPath === 'string' &&
    typeof value.sessionId === 'string' &&
    typeof value.status === 'string' &&
    typeof value.lastActivity === 'number' &&
    Array.isArray(value.buffer) &&
    typeof ptyCandidate === 'object' &&
    ptyCandidate !== null &&
    typeof (ptyCandidate as { kill?: unknown }).kill === 'function' &&
    (wsCandidate === null || wsCandidate instanceof WebSocket) &&
    (timeoutIdCandidate === null || typeof timeoutIdCandidate === 'object')
  );
}

interface SessionResult {
  key: string;
  process: IPty;
}

class ShellSessionMapAdapter implements Map<string, ShellSession> {
  public readonly [Symbol.toStringTag] = 'Map';

  public constructor(private readonly inner: Map<string, PtySessionInfo>) {}

  public get size(): number {
    return this.inner.size;
  }

  public clear(): void {
    this.inner.clear();
  }

  public delete(key: string): boolean {
    return this.inner.delete(key);
  }

  public forEach(
    callbackfn: (value: ShellSession, key: string, map: Map<string, ShellSession>) => void,
    thisArg?: unknown
  ): void {
    this.inner.forEach((value, key) => {
      if (!isShellSession(value)) return;
      callbackfn.call(thisArg, value, key, this);
    });
  }

  public get(key: string): ShellSession | undefined {
    const value = this.inner.get(key);
    if (!isShellSession(value)) return undefined;
    return value;
  }

  public has(key: string): boolean {
    return this.inner.has(key);
  }

  public set(key: string, value: ShellSession): this {
    if (!hasPty(value)) {
      throw new Error('PTY session must include a pty instance');
    }
    this.inner.set(key, value);
    return this;
  }

  public entries(): MapIterator<[string, ShellSession]> {
    return this[Symbol.iterator]();
  }

  public *keys(): MapIterator<string> {
    for (const [key] of this) {
      yield key;
    }
  }

  public *values(): MapIterator<ShellSession> {
    for (const [, value] of this) {
      yield value;
    }
  }

  public *[Symbol.iterator](): MapIterator<[string, ShellSession]> {
    for (const [key, value] of this.inner) {
      if (!isShellSession(value)) continue;
      yield [key, value];
    }
  }
}

/**
 * Handle shell WebSocket connections
 * @param ws - The WebSocket connection
 */
export function handleShellConnection(ws: WebSocket): void {
  console.log('Shell client connected');
  const ptySessionsMap = getPtySessionsMap();
  const shellSessionMap = new ShellSessionMapAdapter(ptySessionsMap);
  const _PTY_SESSION_TIMEOUT = getPtySessionTimeout();

  let shellProcess: IPty | null = null;
  let ptySessionKey: string | null = null;

  ws.on('message', async (message: Buffer | string) => {
    try {
      const parsed: unknown = JSON.parse(message.toString());
      if (!isRecord(parsed)) {
        throw new Error('Invalid shell message');
      }

      const data = parseShellWsMessage(parsed);
      if (!data) return;
      console.log('Shell message received:', data.type);

      if (data.type === 'init') {
        const result = handleInit(data, ws, ptySessionsMap, shellSessionMap, _PTY_SESSION_TIMEOUT);
        if (result) {
          ptySessionKey = result.key;
          shellProcess = result.process;
        }
      } else if (data.type === 'input') {
        if (!shellProcess) return;
        handleShellInput({ data: data.data ?? '' }, shellProcess);
      } else if (data.type === 'resize') {
        if (!shellProcess) return;
        handleShellResize({ cols: data.cols ?? 80, rows: data.rows ?? 24 }, shellProcess);
      }
    } catch (error: unknown) {
      console.error('[ERROR] Shell WebSocket error:', getErrorMessage(error));
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'output',
            data: `\r\n\x1b[31mError: ${getErrorMessage(error)}\x1b[0m\r\n`,
          })
        );
      }
    }
  });

  ws.on('close', () => {
    console.log('Shell client disconnected');

    if (ptySessionKey) {
      const session = ptySessionsMap.get(ptySessionKey);
      if (isPtySession(session)) {
        console.log('PTY session kept alive, will timeout in 30 minutes:', ptySessionKey);
        session.ws = null;

        session.timeoutId = setTimeout(() => {
          console.log('PTY session timeout, killing process:', ptySessionKey);
          session.pty.kill();
          ptySessionsMap.delete(ptySessionKey!);
        }, _PTY_SESSION_TIMEOUT);
      }
    }
  });

  ws.on('error', (error: Error) => {
    console.error('[ERROR] Shell WebSocket error:', error);
  });
}

/**
 * Handle shell initialization
 * @param data - The init message data
 * @param ws - The WebSocket connection
 * @param ptySessionsMap - The PTY sessions map
 * @param _PTY_SESSION_TIMEOUT - Session timeout in ms
 * @returns Session key and process, or null if reconnecting
 */
function handleInit(
  data: InitData,
  ws: WebSocket,
  ptySessionsMap: Map<string, PtySessionInfo>,
  shellSessionMap: Map<string, ShellSession>,
  _PTY_SESSION_TIMEOUT: number
): SessionResult | null {
  const projectPath = data.projectPath || process.cwd();
  const sessionId = data.sessionId;
  const hasSession = data.hasSession;
  const provider = data.provider || 'claude';
  const initialCommand = data.initialCommand;
  const isPlainShell =
    data.isPlainShell || (!!initialCommand && !hasSession) || provider === 'plain-shell';

  // Login commands (Claude/Cursor auth) should never reuse cached sessions
  const isLoginCommand =
    initialCommand &&
    (initialCommand.includes('setup-token') ||
      initialCommand.includes('cursor-agent login') ||
      initialCommand.includes('auth login'));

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
    if (isPtySession(oldSession)) {
      console.log('Cleaning up existing login session:', ptySessionKey);
      if (oldSession.timeoutId) clearTimeout(oldSession.timeoutId);
      if (oldSession.pty && oldSession.pty.kill) oldSession.pty.kill();
      ptySessionsMap.delete(ptySessionKey);
    }
  }

  const existingSession = isLoginCommand ? null : ptySessionsMap.get(ptySessionKey);
  if (isPtySession(existingSession)) {
    return reconnectToSession(existingSession, ws, ptySessionKey);
  }

  // Start new session
  return startNewSession(
    data,
    ws,
    ptySessionsMap,
    shellSessionMap,
    ptySessionKey,
    projectPath,
    sessionId,
    hasSession,
    provider,
    initialCommand,
    isPlainShell
  );
}

/**
 * Reconnect to an existing PTY session
 * @param existingSession - The existing session
 * @param ws - The WebSocket connection
 * @param ptySessionKey - The session key
 * @returns Session key and process
 */
function reconnectToSession(
  existingSession: PtySession,
  ws: WebSocket,
  ptySessionKey: string
): SessionResult {
  console.log('Reconnecting to existing PTY session:', ptySessionKey);
  const shellProcess = existingSession.pty;

  if (existingSession.timeoutId) {
    clearTimeout(existingSession.timeoutId);
  }

  ws.send(
    JSON.stringify({
      type: 'output',
      data: `\x1b[36m[Reconnected to existing session]\x1b[0m\r\n`,
    })
  );

  if (existingSession.buffer && existingSession.buffer.length > 0) {
    console.log(`Sending ${existingSession.buffer.length} buffered messages`);
    existingSession.buffer.forEach((bufferedData) => {
      ws.send(
        JSON.stringify({
          type: 'output',
          data: bufferedData,
        })
      );
    });
  }

  existingSession.ws = ws;
  return { key: ptySessionKey, process: shellProcess };
}

/**
 * Start a new PTY session
 * @param data - The init message data
 * @param ws - The WebSocket connection
 * @param ptySessionsMap - The PTY sessions map
 * @param ptySessionKey - The session key
 * @param projectPath - The project path
 * @param sessionId - The session ID
 * @param hasSession - Whether resuming a session
 * @param provider - The CLI provider
 * @param initialCommand - Optional initial command
 * @param isPlainShell - Whether this is plain shell mode
 * @returns Session key and process, or null on error
 */
function startNewSession(
  data: InitData,
  ws: WebSocket,
  ptySessionsMap: Map<string, PtySessionInfo>,
  shellSessionMap: Map<string, ShellSession>,
  ptySessionKey: string,
  projectPath: string,
  sessionId: string | undefined,
  hasSession: boolean | undefined,
  provider: string,
  initialCommand: string | undefined,
  isPlainShell: boolean
): SessionResult | null {
  console.log('[INFO] Starting shell in:', projectPath);
  console.log(
    'Session info:',
    hasSession ? `Resume session ${sessionId}` : isPlainShell ? 'Plain shell mode' : 'New session'
  );
  console.log('Provider:', isPlainShell ? 'plain-shell' : provider);
  if (initialCommand) {
    console.log('Initial command:', initialCommand);
  }

  // First send a welcome message
  let welcomeMsg: string;
  if (isPlainShell) {
    welcomeMsg = `\x1b[36mStarting terminal in: ${projectPath}\x1b[0m\r\n`;
  } else {
    const providerName = provider === 'cursor' ? 'Cursor' : 'Claude';
    welcomeMsg = hasSession
      ? `\x1b[36mResuming ${providerName} session ${sessionId} in: ${projectPath}\x1b[0m\r\n`
      : `\x1b[36mStarting new ${providerName} session in: ${projectPath}\x1b[0m\r\n`;
  }

  ws.send(
    JSON.stringify({
      type: 'output',
      data: welcomeMsg,
    })
  );

  try {
    const { shell, shellArgs, shellCwd } = prepareShellCommand(
      projectPath,
      sessionId || null,
      hasSession || false,
      provider,
      initialCommand,
      isPlainShell
    );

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
        BROWSER: os.platform() === 'win32' ? 'echo "OPEN_URL:"' : 'echo "OPEN_URL:"',
      },
    });

    console.log('Shell process started with PTY, PID:', shellProcess.pid);

    ptySessionsMap.set(ptySessionKey, {
      pty: shellProcess,
      ws: ws,
      buffer: [],
      timeoutId: null,
      projectPath,
      sessionId: sessionId || '',
      status: SESSION_STATUS.RUNNING,
      lastActivity: Date.now(),
    });

    setupShellProcessHandlers(shellProcess, ptySessionKey, shellSessionMap);

    return { key: ptySessionKey, process: shellProcess };
  } catch (spawnError: unknown) {
    console.error('[ERROR] Error spawning process:', getErrorMessage(spawnError));
    ws.send(
      JSON.stringify({
        type: 'output',
        data: `\r\n\x1b[31mError: ${getErrorMessage(spawnError)}\x1b[0m\r\n`,
      })
    );
    return null;
  }
}
