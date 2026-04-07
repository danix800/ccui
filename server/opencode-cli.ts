import { spawn } from 'child_process';

import { writeOpencodeMcpConfig } from '@server/opencode-mcp-config';
import {
  connectSSE,
  createServeSession,
  ensureServeInstance,
  prepareMcpConfig,
  releaseServeInstance,
  sendServeMessage,
} from '@server/opencode-serve';
import { createLogger } from '@server/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { ChildProcess } from 'child_process';

const log = createLogger(import.meta.url);

interface OpencodeRunOptions {
  sessionId?: string;
  projectPath?: string;
  cwd?: string;
  model?: string;
}

interface WebSocketLike {
  send: (data: unknown) => void;
  setSessionId?: (sessionId: string) => void;
}

interface ActiveOpencodeSession {
  status: 'running' | 'completed' | 'aborted' | 'failed';
  startedAt: string;
  projectPath: string;
  lastUserInput: string;
}

const activeOpencodeProcesses = new Map<string, ChildProcess>();
const activeOpencodeSessions = new Map<string, ActiveOpencodeSession>();

function createPendingSessionId(): string {
  return `opencode-pending-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function sendMessage(ws: WebSocketLike, data: unknown): void {
  ws.send(data);
}

function getSessionIdFromEvent(event: unknown): string | null {
  if (!isRecord(event)) return null;
  if (typeof event.sessionID === 'string' && event.sessionID.trim()) return event.sessionID;
  if (typeof event.sessionId === 'string' && event.sessionId.trim()) return event.sessionId;
  if (isRecord(event.data)) {
    const data = event.data;
    if (typeof data.sessionID === 'string' && data.sessionID.trim()) return data.sessionID;
    if (typeof data.sessionId === 'string' && data.sessionId.trim()) return data.sessionId;
  }
  return null;
}

function getTextDelta(event: unknown): string | null {
  if (!isRecord(event)) return null;
  if (event.type !== 'text') return null;

  if (typeof event.text === 'string') return event.text;
  if (typeof event.delta === 'string') return event.delta;
  if (typeof event.content === 'string') return event.content;

  if (isRecord(event.part)) {
    const part = event.part;
    if (typeof part.text === 'string') return part.text;
    if (typeof part.delta === 'string') return part.delta;
    if (typeof part.content === 'string') return part.content;
  }

  return null;
}

function extractToolCall(event: unknown): {
  toolCallId: string;
  toolName: string;
  input: unknown;
  output: unknown;
  isError: boolean;
  hasResult: boolean;
} | null {
  if (!isRecord(event)) return null;
  const part = isRecord(event.part) ? event.part : null;
  const eventType = typeof event.type === 'string' ? event.type : '';
  const partType = part && typeof part.type === 'string' ? part.type : '';
  const isToolEvent = eventType === 'tool_use' || partType === 'tool';
  if (!isToolEvent) return null;

  const toolSource = part ?? event;
  const state = isRecord(toolSource.state) ? toolSource.state : null;
  const toolCallId =
    (typeof toolSource.callID === 'string' && toolSource.callID) ||
    (typeof toolSource.callId === 'string' && toolSource.callId) ||
    '';

  const toolName =
    (typeof toolSource.tool === 'string' && toolSource.tool) ||
    (typeof toolSource.name === 'string' && toolSource.name) ||
    'UnknownTool';

  const input = toolSource.input ?? null;
  const output = state?.output ?? state?.error ?? null;
  const status = typeof state?.status === 'string' ? state.status : '';
  const isError = Boolean(state?.error) || status === 'error' || status === 'failed';
  const hasResult =
    state !== null &&
    ('output' in state || 'error' in state || status === 'done' || status === 'completed');

  if (!toolCallId) return null;
  return { toolCallId, toolName, input, output, isError, hasResult };
}

export async function runOpencode(
  command: string,
  options: OpencodeRunOptions = {},
  ws: WebSocketLike
): Promise<void> {
  const workingDirectory = options.cwd || options.projectPath || process.cwd();

  // Write MCP server configs to opencode.json before spawning
  try {
    const mcpCount = await writeOpencodeMcpConfig(workingDirectory);
    if (mcpCount > 0) {
      log.info(`Injected ${mcpCount} MCP server(s) for session in ${workingDirectory}`);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn(`Failed to write MCP config: ${message}`);
  }

  return new Promise((resolve, reject) => {
    const args = ['run', command, '--format', 'json', '--dir', workingDirectory];

    if (options.sessionId) {
      args.push('--session', options.sessionId, '--continue');
    }
    if (options.model) {
      args.push('--model', options.model);
    }

    const processKey = options.sessionId || createPendingSessionId();
    let currentSessionId = options.sessionId || processKey;
    let sessionCreatedSent = Boolean(options.sessionId);
    let stdoutBuffer = '';
    let assistantText = '';
    let statusSentActive = false;
    const announcedToolCalls = new Set<string>();

    const opencodeProcess = spawn('opencode', args, {
      cwd: workingDirectory,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    activeOpencodeProcesses.set(processKey, opencodeProcess);
    activeOpencodeSessions.set(currentSessionId, {
      status: 'running',
      startedAt: new Date().toISOString(),
      projectPath: workingDirectory,
      lastUserInput: command,
    });

    const remapActiveSession = (nextSessionId: string): void => {
      if (!nextSessionId || nextSessionId === currentSessionId) return;

      const existingInfo = activeOpencodeSessions.get(currentSessionId);
      if (existingInfo) {
        activeOpencodeSessions.delete(currentSessionId);
        activeOpencodeSessions.set(nextSessionId, existingInfo);
      }

      const processRef = activeOpencodeProcesses.get(currentSessionId);
      if (processRef) {
        activeOpencodeProcesses.delete(currentSessionId);
        activeOpencodeProcesses.set(nextSessionId, processRef);
      }

      if (currentSessionId === processKey) {
        activeOpencodeProcesses.delete(processKey);
        activeOpencodeProcesses.set(nextSessionId, opencodeProcess);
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
        provider: 'opencode',
        sessionId,
        providerSessionId: sessionId,
        model: options.model,
        cwd: workingDirectory,
        timestamp: Date.now(),
      });
    };

    const handleParsedEvent = (rawEvent: unknown): void => {
      const maybeSessionId = getSessionIdFromEvent(rawEvent);
      if (maybeSessionId) {
        remapActiveSession(maybeSessionId);
        ensureSessionCreated(maybeSessionId);
      }

      if (!isRecord(rawEvent) || typeof rawEvent.type !== 'string') return;

      if (rawEvent.type === 'step_start') {
        statusSentActive = true;
        sendMessage(ws, {
          type: 'session.status',
          provider: 'opencode',
          isProcessing: true,
          sessionId: currentSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      const textDelta = getTextDelta(rawEvent);
      if (textDelta) {
        assistantText += textDelta;
        sendMessage(ws, {
          type: 'chat.delta',
          kind: 'message',
          delta: textDelta,
          sessionId: currentSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      const toolCall = extractToolCall(rawEvent);
      if (toolCall) {
        if (!announcedToolCalls.has(toolCall.toolCallId)) {
          announcedToolCalls.add(toolCall.toolCallId);
          sendMessage(ws, {
            type: 'chat.tool_call',
            toolCallId: toolCall.toolCallId,
            toolName: toolCall.toolName,
            input: toolCall.input,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
        }

        if (toolCall.hasResult) {
          // Detect permission rejection from the tool result error output.
          // OpenCode auto-rejects permissions in `run` mode, producing an
          // error like "The user rejected permission to use this specific tool call."
          const outputStr = typeof toolCall.output === 'string' ? toolCall.output : '';
          if (toolCall.isError && /rejected permission|permission.*denied/i.test(outputStr)) {
            sendMessage(ws, {
              type: 'permission.auto_denied',
              provider: 'opencode',
              toolName: toolCall.toolName,
              reason: `OpenCode auto-rejected permission for ${toolCall.toolName}. OpenCode sessions run in restricted mode and cannot prompt for interactive permission approval.`,
              sessionId: currentSessionId,
              timestamp: Date.now(),
            });
          }

          sendMessage(ws, {
            type: 'chat.tool_result',
            toolCallId: toolCall.toolCallId,
            output: toolCall.output,
            isError: toolCall.isError,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
        }
        return;
      }

      if (rawEvent.type === 'step_finish') {
        if (assistantText) {
          sendMessage(ws, {
            type: 'chat.message',
            role: 'assistant',
            content: assistantText,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
          assistantText = '';
        }

        statusSentActive = false;
        sendMessage(ws, {
          type: 'session.status',
          provider: 'opencode',
          isProcessing: false,
          sessionId: currentSessionId,
          timestamp: Date.now(),
        });
      }
    };

    opencodeProcess.stdout?.on('data', (chunk: Buffer) => {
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
        } catch {
          // ignore non-JSON output lines
        }
      }
    });

    let stderrBuffer = '';
    opencodeProcess.stderr?.on('data', (chunk: Buffer) => {
      stderrBuffer += chunk.toString();

      while (true) {
        const newlineIndex = stderrBuffer.indexOf('\n');
        if (newlineIndex < 0) break;

        const line = stderrBuffer.slice(0, newlineIndex).trim();
        stderrBuffer = stderrBuffer.slice(newlineIndex + 1);

        if (!line) continue;

        log.warn(`OpenCode stderr: ${line}`);

        // Detect permission auto-rejection messages from opencode CLI.
        // Format: "permission requested <description>; auto-rejecting"
        const permMatch = line.match(/permission requested\s+(.+?);\s*auto-rejecting/i);
        if (permMatch) {
          const description = permMatch[1].trim();
          // Try to extract tool name from the description (e.g., "Bash(ls)")
          const toolMatch = description.match(/^(\w+)/);
          const toolName = toolMatch ? toolMatch[1] : 'UnknownTool';

          sendMessage(ws, {
            type: 'permission.auto_denied',
            provider: 'opencode',
            toolName,
            reason: `OpenCode auto-rejected: ${description}`,
            sessionId: currentSessionId,
            timestamp: Date.now(),
          });
        }
      }
    });

    opencodeProcess.on('close', (code: number | null) => {
      const finalSessionId = currentSessionId || processKey;
      const session = activeOpencodeSessions.get(finalSessionId);
      if (session) {
        session.status = code === 0 ? 'completed' : 'failed';
      }

      activeOpencodeProcesses.delete(finalSessionId);
      activeOpencodeProcesses.delete(processKey);

      if (statusSentActive) {
        sendMessage(ws, {
          type: 'session.status',
          provider: 'opencode',
          isProcessing: false,
          sessionId: finalSessionId,
          timestamp: Date.now(),
        });
      }

      if (code === 0) {
        resolve();
        return;
      }

      sendMessage(ws, {
        type: 'error',
        sessionId: finalSessionId,
        error: `OpenCode exited with code ${String(code)}`,
        timestamp: Date.now(),
      });
      reject(new Error(`OpenCode exited with code ${String(code)}`));
    });

    opencodeProcess.on('error', (error: Error) => {
      const finalSessionId = currentSessionId || processKey;
      const session = activeOpencodeSessions.get(finalSessionId);
      if (session) {
        session.status = 'failed';
      }

      activeOpencodeProcesses.delete(finalSessionId);
      activeOpencodeProcesses.delete(processKey);

      sendMessage(ws, {
        type: 'error',
        sessionId: finalSessionId,
        error: error.message,
        timestamp: Date.now(),
      });

      reject(error);
    });
  });
}

export function abortOpencodeSession(sessionId: string): boolean {
  const process = activeOpencodeProcesses.get(sessionId);
  if (!process) return false;

  process.kill('SIGTERM');
  activeOpencodeProcesses.delete(sessionId);

  const session = activeOpencodeSessions.get(sessionId);
  if (session) {
    session.status = 'aborted';
  }

  return true;
}

export function isOpencodeSessionActive(sessionId: string): boolean {
  const session = activeOpencodeSessions.get(sessionId);
  return session?.status === 'running';
}

export function getActiveOpencodeSessions(): Array<{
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

  for (const [id, session] of activeOpencodeSessions.entries()) {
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

// ---------------------------------------------------------------------------
// Serve-mode runner (interactive permissions via opencode serve HTTP API)
// ---------------------------------------------------------------------------

/**
 * Run an opencode command using `opencode serve` instead of `opencode run`.
 * This enables interactive permission handling: when a tool requires
 * permission, the UI shows a dialog and the user can approve or deny.
 */
export async function runOpencodeServe(
  command: string,
  options: OpencodeRunOptions = {},
  ws: WebSocketLike,
  appSessionId?: string
): Promise<void> {
  const workingDirectory = options.cwd || options.projectPath || process.cwd();

  // Prepare MCP config before starting the serve instance.
  await prepareMcpConfig(workingDirectory);

  const inst = await ensureServeInstance(workingDirectory);

  try {
    // Create or resume a session on the serve instance.
    let opencodeSessionId = options.sessionId || '';
    if (!opencodeSessionId) {
      const result = await createServeSession(workingDirectory);
      opencodeSessionId = result.sessionId;
    }

    const effectiveAppSessionId = appSessionId || opencodeSessionId;

    // Notify the frontend that the session was created.
    ws.send({
      type: 'session.created',
      provider: 'opencode',
      sessionId: effectiveAppSessionId,
      providerSessionId: opencodeSessionId,
      model: options.model,
      cwd: workingDirectory,
      timestamp: Date.now(),
    });

    if (typeof ws.setSessionId === 'function') {
      ws.setSessionId(opencodeSessionId);
    }

    // Track the session.
    activeOpencodeSessions.set(effectiveAppSessionId, {
      status: 'running',
      startedAt: new Date().toISOString(),
      projectPath: workingDirectory,
      lastUserInput: command,
    });

    // Connect SSE for real-time event forwarding (permission.asked, tool calls, etc.)
    connectSSE(inst, opencodeSessionId, effectiveAppSessionId, ws);

    // Signal processing started.
    ws.send({
      type: 'session.status',
      provider: 'opencode',
      isProcessing: true,
      sessionId: effectiveAppSessionId,
      timestamp: Date.now(),
    });

    // Send the user's message to the serve instance.
    await sendServeMessage(inst, opencodeSessionId, command, options.model);

    // The SSE stream will handle all subsequent events (deltas, tool calls,
    // permission requests, status changes). This function returns immediately
    // after sending the message — the session continues asynchronously via SSE.
  } catch (error: unknown) {
    releaseServeInstance(workingDirectory);
    const message = error instanceof Error ? error.message : String(error);
    ws.send({
      type: 'error',
      error: `OpenCode serve error: ${message}`,
      timestamp: Date.now(),
    });
    throw error;
  }
}
