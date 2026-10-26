/**
 * DSH ACP Runtime
 *
 * Drives `dsh --profile acp` over the Agent Client Protocol (JSON-RPC, NDJSON
 * on stdio). Unlike the headless profile, ACP is a bidirectional channel: the
 * agent sends `session/request_permission` and waits for the client's answer,
 * which is what lets the CCUI permission banner actually decide an escalation.
 *
 * One ACP process serves one turn. Sessions persist in the harness store, so
 * the next turn resumes by id (`session/resume`). This keeps lifecycle simple
 * while still giving real approvals; a long-lived connection can replace it
 * later without changing the event contract.
 *
 * @module dsh-acp
 */

import { spawn } from 'child_process';
import { randomUUID } from 'crypto';

import { resolveDshBinary, sandboxModeFor } from '@server/dsh-cli';
import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { ChildProcess } from 'child_process';

const log = createLogger(import.meta.url);

const PROTOCOL_VERSION = 1;
const INIT_TIMEOUT_MS = 20_000;
const SESSION_TIMEOUT_MS = 60_000;
const CLOSE_TIMEOUT_MS = 5_000;
/** A single prompt can legitimately run for hours; this is only a leak guard. */
const PROMPT_TIMEOUT_MS = 24 * 60 * 60 * 1000;
/** Grace period before a cancelled ACP child is force-killed. */
const ABORT_GRACE_MS = 5_000;

interface DshAcpOptions {
  sessionId?: string;
  projectPath?: string;
  cwd?: string;
  model?: string;
  permissionMode?: string;
}

interface WebSocketLike {
  send: (data: unknown) => void;
  setSessionId?: (sessionId: string) => void;
}

/**
 * Raised when ACP itself cannot start (missing binary, profile boot failure).
 * Callers fall back to the headless runtime instead of failing the turn.
 */
export class DshAcpUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DshAcpUnavailableError';
  }
}

interface ActiveAcpRun {
  status: 'running' | 'completed' | 'aborted' | 'failed';
  startedAt: string;
  projectPath: string;
  lastUserInput: string;
  child: ChildProcess;
  cancel: () => void;
}

interface PendingPermission {
  respond: (allow: boolean) => void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

const activeAcpRuns = new Map<string, ActiveAcpRun>();
const pendingPermissions = new Map<string, PendingPermission>();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function sendMessage(ws: WebSocketLike, data: unknown): void {
  ws.send(data);
}

/** Extract textual content from an ACP `ContentChunk` / tool result block. */
function contentText(content: unknown): string {
  if (!isRecord(content)) return '';

  if (content.type === 'text' && typeof content.text === 'string') return content.text;

  // Tool results wrap content blocks: `{type:'content', content:{type:'text',text}}`.
  if (content.type === 'content' && isRecord(content.content)) {
    return contentText(content.content);
  }

  return '';
}

function toolResultText(update: Record<string, unknown>): string {
  const parts: string[] = [];
  const content = update.content;

  if (Array.isArray(content)) {
    for (const block of content) {
      const text = contentText(block);
      if (text) parts.push(text);
    }
  }

  if (parts.length === 0 && typeof update.rawOutput === 'string') {
    return update.rawOutput;
  }

  return parts.join('\n').trim();
}

/**
 * Find the `model` config option value matching a CCUI model id.
 *
 * ACP encodes a route as either `provider/model` or the JSON tuple ACP v1
 * returns in practice (`["deepseek-official","deepseek-v4-flash"]`), so match
 * the raw value, the advertised name, and every component of a tuple.
 */
function resolveModelValue(configOptions: unknown, model: string): string | null {
  if (!Array.isArray(configOptions)) return null;

  const matches = (value: string, name: string | undefined): boolean => {
    if (value === model) return true;
    if (name === model) return true;
    if (value.endsWith(`/${model}`)) return true;

    if (value.startsWith('[')) {
      try {
        const tuple: unknown = JSON.parse(value);
        if (Array.isArray(tuple)) {
          return tuple.some((part) => part === model);
        }
      } catch (_error) {
        // Not a tuple; fall through.
      }
    }

    return false;
  };

  for (const option of configOptions) {
    if (!isRecord(option) || option.id !== 'model') continue;
    const groups = option.options;
    if (!Array.isArray(groups)) continue;

    for (const group of groups) {
      if (!isRecord(group) || !Array.isArray(group.options)) continue;
      for (const entry of group.options) {
        if (!isRecord(entry) || typeof entry.value !== 'string') continue;
        const name = typeof entry.name === 'string' ? entry.name : undefined;
        if (matches(entry.value, name)) return entry.value;
      }
    }
  }

  return null;
}

/** Pick the allow/reject option ids advertised by the agent. */
function pickPermissionOptions(options: unknown): {
  allowOptionId: string | null;
  rejectOptionId: string | null;
} {
  let allowOptionId: string | null = null;
  let rejectOptionId: string | null = null;

  if (!Array.isArray(options)) return { allowOptionId, rejectOptionId };

  for (const option of options) {
    if (!isRecord(option) || typeof option.optionId !== 'string') continue;
    const kind = typeof option.kind === 'string' ? option.kind : '';
    if (!allowOptionId && kind.startsWith('allow')) allowOptionId = option.optionId;
    if (!rejectOptionId && (kind.startsWith('reject') || kind === 'deny')) {
      rejectOptionId = option.optionId;
    }
  }

  return { allowOptionId, rejectOptionId };
}

// ---------------------------------------------------------------------------
// Public: permission decisions
// ---------------------------------------------------------------------------

/**
 * Answer a pending dsh permission request from the CCUI banner.
 *
 * @param requestId - id sent on the `permission.request` event.
 * @param allow - whether the user allowed the action.
 * @returns true when a pending dsh request matched.
 */
export function resolveDshPermission(requestId: string, allow: boolean): boolean {
  const pending = pendingPermissions.get(requestId);
  if (!pending) return false;

  pendingPermissions.delete(requestId);
  // The caller picked allow/reject; the concrete option id was captured when
  // the request arrived, so a missing id means the agent offered no choice.
  pending.respond(allow);
  return true;
}

// ---------------------------------------------------------------------------
// Public: lifecycle
// ---------------------------------------------------------------------------

export function abortDshAcpSession(sessionId: string): boolean {
  const run = activeAcpRuns.get(sessionId);
  if (!run) return false;

  run.status = 'aborted';
  try {
    run.cancel();
  } catch (_error) {
    // The child may already be gone.
  }

  const killTimer = setTimeout(() => {
    if (run.child.exitCode === null && run.child.signalCode === null) {
      run.child.kill('SIGTERM');
    }
  }, ABORT_GRACE_MS);
  killTimer.unref?.();

  return true;
}

export function isDshAcpSessionActive(sessionId: string): boolean {
  return activeAcpRuns.get(sessionId)?.status === 'running';
}

export function getActiveDshAcpSessions(): Array<{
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

  for (const [id, run] of activeAcpRuns.entries()) {
    if (run.status !== 'running') continue;
    sessions.push({
      id,
      status: run.status,
      startedAt: run.startedAt,
      projectPath: run.projectPath,
      lastUserInput: run.lastUserInput,
    });
  }

  return sessions;
}

// ---------------------------------------------------------------------------
// Turn runner
// ---------------------------------------------------------------------------

/**
 * Run one ACP turn and stream its updates onto the websocket.
 *
 * @throws DshAcpUnavailableError when ACP cannot start, so the caller can fall
 * back to the headless runtime.
 */
export async function runDshAcp(
  command: string,
  options: DshAcpOptions = {},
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

  const binary = resolveDshBinary();
  if (!binary) {
    throw new DshAcpUnavailableError(
      'dsh CLI not found. Install it (`npx @deepseek-ai/dsh` or npm i -g @deepseek-ai/dsh) ' +
        'or set DSH_CLI_PATH to the dsh executable.'
    );
  }

  const sandboxMode = sandboxModeFor(options.permissionMode);
  log.info(`Spawning dsh acp: ${binary} (sandbox: ${sandboxMode})`);

  const child = spawn(binary, ['--profile', 'acp'], {
    cwd: workingDirectory,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, DSH_PERMISSION_MODE: sandboxMode },
  });

  let stdoutBuffer = '';
  let stderrBuffer = '';
  let closed = false;
  let sessionStarted = false;

  let acpSessionId = options.sessionId ?? '';
  let assistantText = '';
  let statusSentActive = false;

  const toolNames = new Map<string, string>();
  const toolInputs = new Map<string, unknown>();
  const turnPermissions = new Set<string>();

  const pending = new Map<number, PendingRequest>();
  let nextRequestId = 1;

  const writeMessage = (message: JsonRpcMessage): void => {
    if (closed) return;
    try {
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    } catch (_error) {
      // The child may have exited between the check and the write.
    }
  };

  const request = (method: string, params: unknown, timeoutMs: number): Promise<unknown> => {
    const id = nextRequestId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
      pending.set(id, { resolve, reject, timer });
      writeMessage({ id, method, params });
    });
  };

  const notify = (method: string, params: unknown): void => {
    writeMessage({ method, params });
  };

  const flushAssistantMessage = (): void => {
    if (!assistantText) return;
    sendMessage(ws, {
      type: 'chat.message',
      role: 'assistant',
      content: assistantText,
      sessionId: acpSessionId,
      timestamp: Date.now(),
    });
    assistantText = '';
  };

  const sendStatus = (isProcessing: boolean): void => {
    sendMessage(ws, {
      type: 'session.status',
      provider: 'dsh',
      isProcessing,
      sessionId: acpSessionId,
      timestamp: Date.now(),
    });
  };

  const answerPermission = (
    jsonRpcId: number | string,
    requestId: string,
    allowOptionId: string | null,
    rejectOptionId: string | null,
    allow: boolean
  ): void => {
    const optionId = allow ? allowOptionId : rejectOptionId;
    writeMessage({
      id: jsonRpcId,
      result: {
        outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' },
      },
    });
    turnPermissions.delete(requestId);
  };

  const handleAgentRequest = (message: JsonRpcMessage): void => {
    const method = typeof message.method === 'string' ? message.method : '';
    const id = message.id;

    if (method !== 'session/request_permission') {
      // CCUI advertises no fs/terminal/elicitation capabilities.
      writeMessage({
        id,
        error: { code: -32601, message: `client method not supported: ${method}` },
      });
      return;
    }

    const params = isRecord(message.params) ? message.params : {};
    const toolCall = isRecord(params.toolCall) ? params.toolCall : {};
    const callId = typeof toolCall.toolCallId === 'string' ? toolCall.toolCallId : '';
    const { allowOptionId, rejectOptionId } = pickPermissionOptions(params.options);
    const requestId = `dsh-perm-${randomUUID()}`;

    turnPermissions.add(requestId);
    pendingPermissions.set(requestId, {
      respond: (allow) => {
        // CCUI sends allow/reject; map it onto the option ids the agent offered.
        if (id !== undefined) answerPermission(id, requestId, allowOptionId, rejectOptionId, allow);
      },
    });

    sendMessage(ws, {
      type: 'permission.request',
      provider: 'dsh',
      requestId,
      toolName: toolNames.get(callId) ?? 'tool',
      input: toolInputs.get(callId) ?? {},
      sessionId: acpSessionId,
      timestamp: Date.now(),
    });
  };

  const handleUpdate = (params: unknown): void => {
    if (!isRecord(params) || !isRecord(params.update)) return;
    const update = params.update;
    const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';

    switch (kind) {
      case 'agent_message_chunk': {
        const text = contentText(update.content);
        if (!text) return;
        assistantText += text;
        sendMessage(ws, {
          type: 'chat.delta',
          kind: 'message',
          delta: text,
          sessionId: acpSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      case 'agent_thought_chunk': {
        const text = contentText(update.content);
        if (!text) return;
        sendMessage(ws, {
          type: 'chat.delta',
          kind: 'thinking',
          delta: text,
          sessionId: acpSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      case 'tool_call': {
        const callId = typeof update.toolCallId === 'string' ? update.toolCallId : '';
        if (!callId) return;
        // Commit text before the tool card so the transcript order matches.
        flushAssistantMessage();

        const toolName =
          typeof update.title === 'string' && update.title
            ? update.title
            : typeof update.name === 'string' && update.name
              ? update.name
              : 'tool';
        toolNames.set(callId, toolName);
        toolInputs.set(callId, update.rawInput ?? {});
        sendMessage(ws, {
          type: 'chat.tool_call',
          toolCallId: callId,
          toolName,
          input: update.rawInput ?? null,
          sessionId: acpSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      case 'tool_call_update': {
        const callId = typeof update.toolCallId === 'string' ? update.toolCallId : '';
        const status = typeof update.status === 'string' ? update.status : '';
        if (!callId || (status !== 'completed' && status !== 'failed')) return;
        sendMessage(ws, {
          type: 'chat.tool_result',
          toolCallId: callId,
          output: toolResultText(update),
          isError: status === 'failed',
          sessionId: acpSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      default:
        return;
    }
  };

  const handleMessage = (message: JsonRpcMessage): void => {
    if (typeof message.method === 'string') {
      if (message.id !== undefined && message.id !== null) {
        handleAgentRequest(message);
        return;
      }
      if (message.method === 'session/update') {
        handleUpdate(message.params);
      }
      return;
    }

    const id = typeof message.id === 'number' ? message.id : Number(message.id);
    const waiter = pending.get(id);
    if (!waiter) return;
    pending.delete(id);
    clearTimeout(waiter.timer);

    if (message.error) {
      waiter.reject(
        new Error(
          typeof message.error.message === 'string' ? message.error.message : 'ACP request failed'
        )
      );
      return;
    }

    waiter.resolve(message.result);
  };

  /** Reject every in-flight request when the child dies. */
  const rejectPending = (error: Error): void => {
    for (const [id, waiter] of pending.entries()) {
      clearTimeout(waiter.timer);
      pending.delete(id);
      waiter.reject(error);
    }
  };

  /** Resolve any permission the user never answered. */
  const cancelPendingPermissions = (): void => {
    for (const requestId of turnPermissions) {
      const entry = pendingPermissions.get(requestId);
      if (!entry) continue;
      pendingPermissions.delete(requestId);
      // Dismiss the banner: the turn is over, so the decision no longer applies.
      sendMessage(ws, {
        type: 'permission.cancelled',
        provider: 'dsh',
        requestId,
        reason: 'dsh turn ended',
        sessionId: acpSessionId,
        timestamp: Date.now(),
      });
      entry.respond(false);
    }
    turnPermissions.clear();
  };

  child.stdout?.on('data', (chunk: Buffer) => {
    stdoutBuffer += chunk.toString();
    while (true) {
      const newlineIndex = stdoutBuffer.indexOf('\n');
      if (newlineIndex < 0) break;
      const line = stdoutBuffer.slice(0, newlineIndex).trim();
      stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
      if (!line) continue;

      let parsed: JsonRpcMessage | null = null;
      try {
        parsed = JSON.parse(line) as JsonRpcMessage;
      } catch (_error) {
        // dsh prints some provider diagnostics (for example the account model
        // listing) to stdout. Recover a JSON object embedded after that prefix.
        const marker = line.indexOf('{"jsonrpc"');
        if (marker > 0) {
          try {
            parsed = JSON.parse(line.slice(marker)) as JsonRpcMessage;
          } catch (_innerError) {
            parsed = null;
          }
        }
      }

      if (parsed) {
        handleMessage(parsed);
      } else {
        log.debug(`dsh acp non-JSON stdout: ${line.slice(0, 200)}`);
      }
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    stderrBuffer += chunk.toString();
    while (true) {
      const newlineIndex = stderrBuffer.indexOf('\n');
      if (newlineIndex < 0) break;
      const line = stderrBuffer.slice(0, newlineIndex).trim();
      stderrBuffer = stderrBuffer.slice(newlineIndex + 1);
      if (line) log.warn(`dsh acp stderr: ${line}`);
    }
  });

  const childClosed = new Promise<void>((resolve) => {
    child.on('close', () => {
      closed = true;
      rejectPending(new Error('dsh acp process exited'));
      cancelPendingPermissions();
      resolve();
    });
  });

  // Separate rejected view of `childClosed` so a mid-turn exit can win the
  // prompt race; the catch keeps the losing rejection handled when it does not.
  const childExitError = childClosed.then(() => {
    throw new Error('dsh acp process exited during the turn');
  });
  void childExitError.catch(() => undefined);

  const spawnFailed = new Promise<Error>((resolve) => {
    child.on('error', (error: NodeJS.ErrnoException) => {
      resolve(
        new DshAcpUnavailableError(
          error.code === 'ENOENT'
            ? `dsh CLI not found at "${binary}". Install it or set DSH_CLI_PATH.`
            : getErrorMessage(error)
        )
      );
    });
  });

  const killChild = (): void => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      child.stdin?.end();
    } catch (_error) {
      // ignore
    }
    child.kill('SIGTERM');
  };

  try {
    // --- Boot protocol -----------------------------------------------------
    await Promise.race([
      request(
        'initialize',
        { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} },
        INIT_TIMEOUT_MS
      ),
      spawnFailed,
    ]);

    // --- Create or resume the session -------------------------------------
    let configOptions: unknown;
    const canResume = Boolean(options.sessionId);

    if (canResume) {
      try {
        const resumed = await request(
          'session/resume',
          { sessionId: options.sessionId, cwd: workingDirectory, mcpServers: [] },
          SESSION_TIMEOUT_MS
        );
        configOptions = isRecord(resumed) ? resumed.configOptions : undefined;
      } catch (error) {
        log.warn(`dsh acp resume failed, starting a new session: ${getErrorMessage(error)}`);
        acpSessionId = '';
      }
    }

    if (!acpSessionId) {
      const created = await request(
        'session/new',
        { cwd: workingDirectory, mcpServers: [] },
        SESSION_TIMEOUT_MS
      );
      const createdId = isRecord(created) ? created.sessionId : undefined;
      if (typeof createdId !== 'string' || !createdId) {
        throw new DshAcpUnavailableError('dsh acp returned no session id');
      }
      acpSessionId = createdId;
      configOptions = isRecord(created) ? created.configOptions : undefined;

      sendMessage(ws, {
        type: 'session.created',
        provider: 'dsh',
        sessionId: acpSessionId,
        providerSessionId: acpSessionId,
        model: options.model,
        cwd: workingDirectory,
        timestamp: Date.now(),
      });
      if (typeof ws.setSessionId === 'function') ws.setSessionId(acpSessionId);
    }

    // --- Model selection ---------------------------------------------------
    const requestedModel = options.model?.trim();
    if (requestedModel && configOptions) {
      const value = resolveModelValue(configOptions, requestedModel);
      if (value) {
        await request(
          'session/set_config_option',
          { sessionId: acpSessionId, configId: 'model', value },
          SESSION_TIMEOUT_MS
        );
      } else {
        log.warn(`dsh acp model "${requestedModel}" is not in the catalog; keeping the default`);
        // Silent fallback would make the model picker look broken, so say it.
        sendMessage(ws, {
          type: 'chat.message',
          role: 'system',
          content: `Model "${requestedModel}" is not available in this dsh install; the session default is being used.`,
          sessionId: acpSessionId,
          timestamp: Date.now(),
        });
      }
    }

    sessionStarted = true;

    // --- Register for abort/status ----------------------------------------
    activeAcpRuns.set(acpSessionId, {
      status: 'running',
      startedAt: new Date().toISOString(),
      projectPath: workingDirectory,
      lastUserInput: command,
      child,
      cancel: () => notify('session/cancel', { sessionId: acpSessionId }),
    });

    // --- Prompt ------------------------------------------------------------
    statusSentActive = true;
    sendStatus(true);

    const promptResult = await Promise.race([
      request(
        'session/prompt',
        { sessionId: acpSessionId, prompt: [{ type: 'text', text: command }] },
        PROMPT_TIMEOUT_MS
      ),
      spawnFailed,
      childExitError,
    ]);

    const stopReason =
      isRecord(promptResult) && typeof promptResult.stopReason === 'string'
        ? promptResult.stopReason
        : '';

    flushAssistantMessage();
    if (statusSentActive) {
      statusSentActive = false;
      sendStatus(false);
    }

    const run = activeAcpRuns.get(acpSessionId);
    const aborted = run?.status === 'aborted' || stopReason === 'cancelled';
    if (run) run.status = aborted ? 'aborted' : 'completed';

    // Graceful close so the harness flushes the session before exit.
    try {
      await request('session/close', { sessionId: acpSessionId }, CLOSE_TIMEOUT_MS);
    } catch (_error) {
      // Closing is best-effort; the process is about to exit anyway.
    }
  } catch (error) {
    const message = getErrorMessage(error);

    if (!sessionStarted) {
      // ACP could not start at all: let the caller fall back to headless.
      killChild();
      await childClosed.catch(() => undefined);
      throw new DshAcpUnavailableError(message);
    }

    const run = activeAcpRuns.get(acpSessionId);

    // A user abort is a normal outcome, not a failure.
    if (run?.status === 'aborted') {
      flushAssistantMessage();
      if (statusSentActive) {
        statusSentActive = false;
        sendStatus(false);
      }
      return;
    }

    flushAssistantMessage();
    if (statusSentActive) {
      statusSentActive = false;
      sendStatus(false);
    }

    if (run) run.status = 'failed';

    sendMessage(ws, {
      type: 'error',
      sessionId: acpSessionId,
      error: `dsh acp: ${message}`,
      timestamp: Date.now(),
    });
    throw new Error(`dsh acp: ${message}`);
  } finally {
    cancelPendingPermissions();
    if (acpSessionId) activeAcpRuns.delete(acpSessionId);
    killChild();
  }
}
