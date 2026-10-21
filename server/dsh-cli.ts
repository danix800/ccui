/**
 * DSH (DeepSeek Harness) CLI Runtime
 *
 * Drives `dsh --profile headless --json` as a one-shot-per-turn subprocess and
 * maps its newline-delimited event stream onto the shared `WsEvent` contract.
 *
 * Channel rationale: the headless profile is the automation surface DSH ships
 * (`@deepseek-ai/dsh-headless`), exposing a bounded NDJSON projection of one
 * agent run. It has no `--model` flag, so model selection is injected through a
 * per-invocation `--patch` overlay on the composed `agent-default-model` row.
 *
 * @module dsh-cli
 */

import { spawn } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { ChildProcess } from 'child_process';

const log = createLogger(import.meta.url);

interface DshRunOptions {
  sessionId?: string;
  projectPath?: string;
  cwd?: string;
  model?: string;
}

interface WebSocketLike {
  send: (data: unknown) => void;
  setSessionId?: (sessionId: string) => void;
}

interface ActiveDshSession {
  status: 'running' | 'completed' | 'aborted' | 'failed';
  startedAt: string;
  projectPath: string;
  lastUserInput: string;
}

/** Grace period before a hung dsh child is force-killed. */
const ABORT_GRACE_MS = 5000;

const activeDshProcesses = new Map<string, ChildProcess>();
const activeDshSessions = new Map<string, ActiveDshSession>();

function createPendingSessionId(): string {
  return `dsh-pending-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Resolve the dsh executable. Deployments that install dsh outside PATH can
 * point DSH_CLI_PATH at the binary, mirroring CLAUDE_CLI_PATH.
 */
function resolveDshBinary(): string {
  const configured = process.env.DSH_CLI_PATH?.trim();
  return configured && configured.length > 0 ? configured : 'dsh';
}

function sendMessage(ws: WebSocketLike, data: unknown): void {
  ws.send(data);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

/**
 * Extract the `kind` of a `turn_end` reason. DSH models the reason as an
 * extensible discriminated object, e.g. `{ kind: 'completed' }`.
 */
function getTurnEndKind(reason: unknown): string | null {
  if (typeof reason === 'string') return reason;
  if (isRecord(reason) && typeof reason.kind === 'string') return reason.kind;
  return null;
}

/**
 * Write a minimal patch overlay that overrides the composed default model.
 *
 * @param model - provider model id to apply to this invocation.
 * @returns the created temp directory and the overlay file path inside it.
 */
function writeModelPatch(model: string): { dir: string; file: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'ccui-dsh-'));
  const file = path.join(dir, 'model.yml');
  // JSON string quoting is valid YAML, so embedded quotes cannot break the file.
  const provider = process.env.DSH_DEFAULT_PROVIDER?.trim() || 'deepseek-official';
  const contents = [
    '- id: agent-default-model',
    '  config:',
    `    provider: ${JSON.stringify(provider)}`,
    `    model: ${JSON.stringify(model)}`,
    '',
  ].join('\n');
  writeFileSync(file, contents, 'utf8');
  return { dir, file };
}

/**
 * Build the launcher + app argument vector.
 *
 * Launcher flags must precede the first token the launcher does not recognize;
 * `--json` starts the headless app's own argument family.
 */
function buildArgs(
  command: string,
  options: DshRunOptions
): { args: string[]; patchDir: string | null } {
  const args = ['--profile', 'headless'];
  let patchDir: string | null = null;

  const model = options.model?.trim();
  if (model) {
    const patch = writeModelPatch(model);
    patchDir = patch.dir;
    args.push('--patch', patch.file);
  }

  args.push('--json');
  if (options.sessionId) {
    args.push('--session-id', options.sessionId);
  }
  args.push(command);
  return { args, patchDir };
}

/**
 * Run one DSH turn and stream its events onto the websocket.
 *
 * The returned promise resolves when the child exits with code 0 and rejects
 * otherwise, matching the other runtime wrappers in this repository.
 */
export async function runDsh(
  command: string,
  options: DshRunOptions = {},
  ws: WebSocketLike
): Promise<void> {
  const workingDirectory = options.cwd || options.projectPath || process.cwd();

  if (!command.trim()) {
    sendMessage(ws, {
      type: 'error',
      error: 'dsh requires a non-empty task',
      timestamp: Date.now(),
    });
    return;
  }

  return new Promise((resolve, reject) => {
    const { args, patchDir } = buildArgs(command, options);

    const cleanupPatch = (): void => {
      if (!patchDir) return;
      try {
        rmSync(patchDir, { recursive: true, force: true });
      } catch (_error) {
        // Temp cleanup is best-effort.
      }
    };

    const processKey = options.sessionId || createPendingSessionId();
    let currentSessionId = options.sessionId || processKey;
    let sessionCreatedSent = Boolean(options.sessionId);
    let stdoutBuffer = '';
    let stderrBuffer = '';
    let assistantText = '';
    let statusSentActive = false;
    let turnEndKind: string | null = null;

    const dshProcess = spawn(resolveDshBinary(), args, {
      cwd: workingDirectory,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    activeDshProcesses.set(processKey, dshProcess);
    activeDshSessions.set(currentSessionId, {
      status: 'running',
      startedAt: new Date().toISOString(),
      projectPath: workingDirectory,
      lastUserInput: command,
    });

    const remapActiveSession = (nextSessionId: string): void => {
      if (!nextSessionId || nextSessionId === currentSessionId) return;

      const existingInfo = activeDshSessions.get(currentSessionId);
      if (existingInfo) {
        activeDshSessions.delete(currentSessionId);
        activeDshSessions.set(nextSessionId, existingInfo);
      }

      const processRef = activeDshProcesses.get(currentSessionId);
      if (processRef) {
        activeDshProcesses.delete(currentSessionId);
        activeDshProcesses.set(nextSessionId, processRef);
      }

      if (currentSessionId === processKey) {
        activeDshProcesses.delete(processKey);
        activeDshProcesses.set(nextSessionId, dshProcess);
      }

      currentSessionId = nextSessionId;
      if (typeof ws.setSessionId === 'function') {
        ws.setSessionId(nextSessionId);
      }
    };

    const ensureSessionCreated = (sessionId: string): void => {
      if (sessionCreatedSent) return;
      sessionCreatedSent = true;
      sendMessage(ws, {
        type: 'session.created',
        provider: 'dsh',
        sessionId,
        providerSessionId: sessionId,
        model: options.model,
        cwd: workingDirectory,
        timestamp: Date.now(),
      });
    };

    /** Commit accumulated assistant text as one complete message. */
    const flushAssistantMessage = (): void => {
      if (!assistantText) return;
      sendMessage(ws, {
        type: 'chat.message',
        role: 'assistant',
        content: assistantText,
        sessionId: currentSessionId,
        timestamp: Date.now(),
      });
      assistantText = '';
    };

    const sendStatus = (isProcessing: boolean): void => {
      sendMessage(ws, {
        type: 'session.status',
        provider: 'dsh',
        isProcessing,
        sessionId: currentSessionId,
        timestamp: Date.now(),
      });
    };

    const handleParsedEvent = (rawEvent: unknown): void => {
      if (!isRecord(rawEvent) || typeof rawEvent.type !== 'string') return;

      switch (rawEvent.type) {
        case 'session': {
          const sessionId =
            typeof rawEvent.sessionId === 'string' ? rawEvent.sessionId : currentSessionId;
          remapActiveSession(sessionId);
          ensureSessionCreated(sessionId);
          return;
        }

        case 'status': {
          const phase = typeof rawEvent.phase === 'string' ? rawEvent.phase : '';
          if (phase === 'turn_start' || phase === 'step_start') {
            if (!statusSentActive) {
              statusSentActive = true;
              sendStatus(true);
            }
            return;
          }
          if (phase === 'step_end') {
            flushAssistantMessage();
            return;
          }
          if (phase === 'turn_end') {
            turnEndKind = getTurnEndKind(rawEvent.reason);
            flushAssistantMessage();
            if (statusSentActive) {
              statusSentActive = false;
              sendStatus(false);
            }
          }
          return;
        }

        case 'thinking': {
          if (typeof rawEvent.text !== 'string' || !rawEvent.text) return;
          sendMessage(ws, {
            type: 'chat.delta',
            kind: 'thinking',
            delta: rawEvent.text,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
          return;
        }

        case 'text': {
          if (typeof rawEvent.text !== 'string' || !rawEvent.text) return;
          assistantText += rawEvent.text;
          sendMessage(ws, {
            type: 'chat.delta',
            kind: 'message',
            delta: rawEvent.text,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
          return;
        }

        case 'tool_call': {
          const toolCallId = typeof rawEvent.callId === 'string' ? rawEvent.callId : null;
          const toolName = typeof rawEvent.tool === 'string' ? rawEvent.tool : 'UnknownTool';
          if (!toolCallId) return;
          sendMessage(ws, {
            type: 'chat.tool_call',
            toolCallId,
            toolName,
            input: rawEvent.input ?? null,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
          return;
        }

        case 'tool_result': {
          const toolCallId = typeof rawEvent.callId === 'string' ? rawEvent.callId : null;
          if (!toolCallId) return;
          const status = typeof rawEvent.status === 'string' ? rawEvent.status : 'completed';
          sendMessage(ws, {
            type: 'chat.tool_result',
            toolCallId,
            output: rawEvent.result ?? null,
            isError: status === 'error',
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
          return;
        }

        case 'final': {
          flushAssistantMessage();
          if (statusSentActive) {
            statusSentActive = false;
            sendStatus(false);
          }
          return;
        }

        case 'error': {
          const message =
            typeof rawEvent.message === 'string' ? rawEvent.message : 'dsh reported an error';
          sendMessage(ws, {
            type: 'error',
            sessionId: currentSessionId,
            error: message,
            timestamp: Date.now(),
          });
          return;
        }

        default:
          return;
      }
    };

    dshProcess.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString();

      while (true) {
        const newlineIndex = stdoutBuffer.indexOf('\n');
        if (newlineIndex < 0) break;

        const line = stdoutBuffer.slice(0, newlineIndex).trim();
        stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);

        if (!line) continue;

        try {
          const parsed = JSON.parse(line) as unknown;
          handleParsedEvent(parsed);
        } catch (_error) {
          // stdout is protocol-only in --json mode; keep unexpected lines as debug.
          log.debug(`dsh non-JSON stdout: ${line.slice(0, 200)}`);
        }
      }
    });

    dshProcess.stderr?.on('data', (chunk: Buffer) => {
      stderrBuffer += chunk.toString();

      while (true) {
        const newlineIndex = stderrBuffer.indexOf('\n');
        if (newlineIndex < 0) break;

        const line = stderrBuffer.slice(0, newlineIndex).trim();
        stderrBuffer = stderrBuffer.slice(newlineIndex + 1);

        if (!line) continue;
        log.warn(`dsh stderr: ${line}`);
      }
    });

    dshProcess.on('close', (code: number | null) => {
      const finalSessionId = currentSessionId || processKey;

      // Flush anything left when the process ends without a step/turn boundary.
      flushAssistantMessage();

      const session = activeDshSessions.get(finalSessionId);
      if (session) {
        session.status = code === 0 ? 'completed' : 'failed';
      }

      activeDshProcesses.delete(finalSessionId);
      activeDshProcesses.delete(processKey);
      cleanupPatch();

      if (statusSentActive) {
        statusSentActive = false;
        sendStatus(false);
      }

      if (code === 0) {
        resolve();
        return;
      }

      const failureReason = turnEndKind ? ` (turn ended: ${turnEndKind})` : '';
      sendMessage(ws, {
        type: 'error',
        sessionId: finalSessionId,
        error: `dsh exited with code ${String(code)}${failureReason}`,
        timestamp: Date.now(),
      });
      reject(new Error(`dsh exited with code ${String(code)}${failureReason}`));
    });

    dshProcess.on('error', (error: Error) => {
      const finalSessionId = currentSessionId || processKey;
      const session = activeDshSessions.get(finalSessionId);
      if (session) {
        session.status = 'failed';
      }

      activeDshProcesses.delete(finalSessionId);
      activeDshProcesses.delete(processKey);
      cleanupPatch();

      sendMessage(ws, {
        type: 'error',
        sessionId: finalSessionId,
        error: getErrorMessage(error),
        timestamp: Date.now(),
      });

      reject(error);
    });
  });
}

/**
 * Terminate the dsh child owning a session.
 *
 * @param sessionId - provider session id (or the pending id used at spawn time).
 * @returns true when a live process was found and signalled.
 */
export function abortDshSession(sessionId: string): boolean {
  const child = activeDshProcesses.get(sessionId);
  if (!child) return false;

  child.kill('SIGTERM');
  activeDshProcesses.delete(sessionId);

  const session = activeDshSessions.get(sessionId);
  if (session) {
    session.status = 'aborted';
  }

  // Force-kill a child that ignores SIGTERM so a hung run cannot leak.
  const killTimer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
  }, ABORT_GRACE_MS);
  killTimer.unref?.();

  return true;
}

export function isDshSessionActive(sessionId: string): boolean {
  const session = activeDshSessions.get(sessionId);
  return session?.status === 'running';
}

export function getActiveDshSessions(): Array<{
  id: string;
  status: string;
  startedAt: string;
  projectPath: string;
  lastUserInput: string;
}> {
  const sessions: Array<{
    id: string;
    status: string;
    startedAt: string;
    projectPath: string;
    lastUserInput: string;
  }> = [];

  for (const [id, session] of activeDshSessions.entries()) {
    if (session.status === 'running') {
      sessions.push({
        id,
        status: session.status,
        startedAt: session.startedAt,
        projectPath: session.projectPath,
        lastUserInput: session.lastUserInput,
      });
    }
  }

  return sessions;
}
