/**
 * OpenCode Serve Manager
 *
 * Manages per-directory opencode serve instances and provides HTTP/SSE-based
 * session handling with interactive permission support.
 *
 * Instead of `opencode run` (which auto-rejects permissions), this module
 * starts `opencode serve` and communicates via its HTTP API, allowing
 * permission requests to be forwarded to the UI for user approval.
 */

import { spawn } from 'child_process';

import { writeOpencodeMcpConfig } from '@server/opencode-mcp-config';
import { isRecord } from '@shared/utils/record';

import type { ChildProcess } from 'child_process';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WebSocketLike {
  send: (data: unknown) => void;
  setSessionId?: (sessionId: string) => void;
}

interface ServeInstance {
  process: ChildProcess;
  port: number;
  baseUrl: string;
  directory: string;
  /** Maps opencode permission requestId → WebSocket + sessionId for forwarding. */
  pendingPermissions: Map<string, { ws: WebSocketLike; sessionId: string }>;
  sseAbortController: AbortController | null;
  /** WebSocket listeners keyed by opencode session ID. */
  sessionListeners: Map<string, WebSocketLike>;
  refCount: number;
}

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

const instances = new Map<string, ServeInstance>();
const startingInstances = new Map<string, Promise<ServeInstance>>();

// ---------------------------------------------------------------------------
// Serve instance lifecycle
// ---------------------------------------------------------------------------

/**
 * Ensure an opencode serve instance is running for the given directory.
 * Reuses existing instances and handles concurrent startup requests.
 */
export async function ensureServeInstance(directory: string): Promise<ServeInstance> {
  const existing = instances.get(directory);
  if (existing) {
    // Verify the process is still alive.
    if (existing.process.exitCode !== null || existing.process.killed) {
      console.warn('[OpenCode Serve] Stale instance detected, cleaning up');
      existing.sseAbortController?.abort();
      instances.delete(directory);
    } else {
      existing.refCount++;
      return existing;
    }
  }

  // Deduplicate concurrent startup requests for the same directory.
  const pending = startingInstances.get(directory);
  if (pending) {
    const inst = await pending;
    inst.refCount++;
    return inst;
  }

  const promise = startServe(directory);
  startingInstances.set(directory, promise);

  try {
    const inst = await promise;
    inst.refCount = 1;
    instances.set(directory, inst);
    return inst;
  } finally {
    startingInstances.delete(directory);
  }
}

/**
 * Release a reference to a serve instance. When refCount hits 0 the
 * process is NOT killed immediately (kept warm for reuse). Call
 * `shutdownServeInstance` for hard cleanup.
 */
export function releaseServeInstance(directory: string): void {
  const inst = instances.get(directory);
  if (inst) inst.refCount = Math.max(0, inst.refCount - 1);
}

/**
 * Hard-stop a serve instance and clean up all resources.
 */
export function shutdownServeInstance(directory: string): void {
  const inst = instances.get(directory);
  if (!inst) return;

  inst.sseAbortController?.abort();
  inst.process.kill('SIGTERM');
  instances.delete(directory);
}

// ---------------------------------------------------------------------------
// Internal: start opencode serve
// ---------------------------------------------------------------------------

function startServe(directory: string): Promise<ServeInstance> {
  return new Promise((resolve, reject) => {
    const args = ['serve', '--port', '0', '--print-logs'];
    const proc = spawn('opencode', args, {
      cwd: directory,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    // Close stdin immediately – opencode serve doesn't need it.
    proc.stdin?.end();

    let stderrBuf = '';
    let resolved = false;
    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        proc.kill('SIGTERM');
        reject(new Error('[OpenCode Serve] Timed out waiting for port'));
      }
    }, 30_000);

    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
      if (resolved) return;

      // Look for the listening port in stderr logs.
      // Pattern: "listening on http://127.0.0.1:<PORT>"
      const portMatch =
        stderrBuf.match(/listening on http:\/\/[\w.:]+:(\d+)/i) ?? stderrBuf.match(/port=(\d+)/);
      if (portMatch) {
        clearTimeout(timeout);
        resolved = true;
        const port = Number(portMatch[1]);
        const inst: ServeInstance = {
          process: proc,
          port,
          baseUrl: `http://127.0.0.1:${port}`,
          directory,
          pendingPermissions: new Map(),
          sseAbortController: null,
          sessionListeners: new Map(),
          refCount: 0,
        };
        console.log(`[OpenCode Serve] Started on port ${port} for ${directory}`);
        resolve(inst);
      }
    });

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (resolved) return;
      const str = chunk.toString();
      // The "listening on" message may appear on stdout.
      const portMatch = str.match(/listening on http:\/\/[\w.:]+:(\d+)/i);
      if (portMatch) {
        clearTimeout(timeout);
        resolved = true;
        const port = Number(portMatch[1]);
        const inst: ServeInstance = {
          process: proc,
          port,
          baseUrl: `http://127.0.0.1:${port}`,
          directory,
          pendingPermissions: new Map(),
          sseAbortController: null,
          sessionListeners: new Map(),
          refCount: 0,
        };
        console.log(`[OpenCode Serve] Started on port ${port} for ${directory}`);
        resolve(inst);
      }
    });

    proc.on('error', (err: Error) => {
      clearTimeout(timeout);
      if (!resolved) {
        resolved = true;
        reject(err);
      }
    });

    proc.on('close', (code: number | null) => {
      clearTimeout(timeout);
      instances.delete(directory);
      if (!resolved) {
        resolved = true;
        reject(new Error(`[OpenCode Serve] Exited with code ${code} before port was detected`));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function _serveGet(inst: ServeInstance, path: string): Promise<unknown> {
  const res = await fetch(`${inst.baseUrl}${path}`, {
    headers: { 'x-opencode-directory': inst.directory },
  });
  if (!res.ok) throw new Error(`OpenCode API ${path}: ${res.status} ${res.statusText}`);
  return res.json();
}

async function servePost(inst: ServeInstance, path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${inst.baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-opencode-directory': inst.directory,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenCode API POST ${path}: ${res.status} ${text}`);
  }
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------
// Session & message API
// ---------------------------------------------------------------------------

export async function createServeSession(
  directory: string
): Promise<{ sessionId: string; instance: ServeInstance }> {
  const inst = await ensureServeInstance(directory);
  const result = (await servePost(inst, '/session', { directory })) as Record<string, unknown>;
  const sessionId = typeof result.id === 'string' ? result.id : '';
  if (!sessionId) throw new Error('[OpenCode Serve] Session creation returned no id');
  return { sessionId, instance: inst };
}

export async function sendServeMessage(
  inst: ServeInstance,
  sessionId: string,
  content: string,
  model?: string
): Promise<void> {
  const body: Record<string, unknown> = {
    parts: [{ type: 'text', text: content }],
  };
  // Model format: "provider/modelId" → { providerID, modelID }
  if (model && model.includes('/')) {
    const [providerID, modelID] = model.split('/', 2);
    body.model = { providerID, modelID };
  }
  await servePost(inst, `/session/${sessionId}/message`, body);
}

// ---------------------------------------------------------------------------
// Permission reply
// ---------------------------------------------------------------------------

/**
 * Reply to a pending opencode permission request.
 * @param requestId - The opencode permission request ID (per_xxx)
 * @param reply - 'once' | 'always' | 'reject'
 * @param message - Optional feedback message
 */
export async function replyToPermission(
  requestId: string,
  reply: 'once' | 'always' | 'reject',
  message?: string
): Promise<void> {
  // Find which instance owns this permission request.
  for (const inst of instances.values()) {
    if (inst.pendingPermissions.has(requestId)) {
      const body: Record<string, unknown> = { reply };
      if (message) body.message = message;
      await servePost(inst, `/permission/${requestId}/reply`, body);
      inst.pendingPermissions.delete(requestId);
      return;
    }
  }
  console.warn(`[OpenCode Serve] No pending permission found for ${requestId}`);
}

// ---------------------------------------------------------------------------
// SSE event listener
// ---------------------------------------------------------------------------

/**
 * Connect to the opencode serve SSE stream and translate events for a given
 * opencode session into our WebSocket event format.
 */
export function connectSSE(
  inst: ServeInstance,
  opencodeSessionId: string,
  appSessionId: string,
  ws: WebSocketLike
): void {
  inst.sessionListeners.set(opencodeSessionId, ws);

  // Only start one SSE connection per serve instance.
  if (inst.sseAbortController) return;

  const controller = new AbortController();
  inst.sseAbortController = controller;

  const url = `${inst.baseUrl}/event?directory=${encodeURIComponent(inst.directory)}`;

  void (async () => {
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'text/event-stream' },
      });
      if (!res.ok || !res.body) {
        console.error(`[OpenCode SSE] Failed: ${res.status}`);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true });

        // Parse SSE frames: "data: <json>\n\n"
        while (true) {
          const frameEnd = sseBuffer.indexOf('\n\n');
          if (frameEnd < 0) break;

          const frame = sseBuffer.slice(0, frameEnd);
          sseBuffer = sseBuffer.slice(frameEnd + 2);

          const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
          if (!dataLine) continue;

          const jsonStr = dataLine.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const event = JSON.parse(jsonStr) as unknown;
            handleSSEEvent(inst, event, appSessionId);
          } catch {
            // ignore unparseable frames
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      console.error('[OpenCode SSE] Connection error:', err);
    }
  })();
}

// ---------------------------------------------------------------------------
// SSE event → WebSocket event translation
// ---------------------------------------------------------------------------

function handleSSEEvent(inst: ServeInstance, raw: unknown, appSessionId: string): void {
  if (!isRecord(raw) || typeof raw.type !== 'string') return;
  const props = isRecord(raw.properties) ? raw.properties : raw;

  const opencodeSessionId =
    (typeof props.sessionID === 'string' && props.sessionID) ||
    (typeof props.sessionId === 'string' && props.sessionId) ||
    '';

  // Find the WebSocket for this opencode session.
  const ws = inst.sessionListeners.get(opencodeSessionId);
  if (!ws) return; // Event for a session we're not tracking.

  const now = Date.now();

  switch (raw.type) {
    // -----------------------------------------------------------------------
    // Permission events
    // -----------------------------------------------------------------------
    case 'permission.asked': {
      const permId = typeof props.id === 'string' ? props.id : '';
      const permission = typeof props.permission === 'string' ? props.permission : 'UnknownTool';
      const patterns = Array.isArray(props.patterns) ? props.patterns : [];
      const metadata = isRecord(props.metadata) ? props.metadata : {};

      if (permId) {
        inst.pendingPermissions.set(permId, { ws, sessionId: appSessionId });
      }

      // Build a human-readable input summary from patterns + metadata.
      let inputSummary: unknown = patterns.join(' ');
      if (isRecord(metadata) && typeof metadata.command === 'string') {
        inputSummary = { command: metadata.command };
      } else if (patterns.length > 0) {
        inputSummary = { command: patterns[0] };
      }

      ws.send({
        type: 'permission.request',
        provider: 'opencode',
        requestId: permId,
        toolName: permission,
        input: inputSummary,
        sessionId: appSessionId,
        timestamp: now,
      });
      break;
    }

    case 'permission.replied': {
      const requestID = typeof props.requestID === 'string' ? props.requestID : '';
      inst.pendingPermissions.delete(requestID);
      // The frontend will receive the tool result naturally; no extra event needed.
      break;
    }

    // -----------------------------------------------------------------------
    // Session status events
    // -----------------------------------------------------------------------
    case 'session.status': {
      const status = typeof props.status === 'string' ? props.status : '';
      const isProcessing = status === 'busy' || status === 'processing';
      ws.send({
        type: 'session.status',
        provider: 'opencode',
        isProcessing,
        sessionId: appSessionId,
        timestamp: now,
      });
      break;
    }

    // -----------------------------------------------------------------------
    // Message part events (text deltas, tool calls, tool results)
    // -----------------------------------------------------------------------
    case 'message.part.updated': {
      const part = isRecord(props) ? props : null;
      if (!part) break;

      const partType = typeof part.type === 'string' ? part.type : '';

      // Text content
      if (partType === 'text') {
        const content = typeof part.content === 'string' ? part.content : '';
        if (content) {
          ws.send({
            type: 'chat.delta',
            kind: 'message',
            delta: content,
            sessionId: appSessionId,
            timestamp: now,
          });
        }
        break;
      }

      // Tool call / result
      if (partType === 'tool') {
        const callID =
          (typeof part.callID === 'string' && part.callID) ||
          (typeof part.callId === 'string' && part.callId) ||
          '';
        const toolName =
          (typeof part.tool === 'string' && part.tool) ||
          (typeof part.name === 'string' && part.name) ||
          'UnknownTool';
        const state = isRecord(part.state) ? part.state : null;
        const status = typeof state?.status === 'string' ? state.status : '';
        const input = part.input ?? null;

        if (callID) {
          // Always emit tool_call (frontend deduplicates).
          ws.send({
            type: 'chat.tool_call',
            toolCallId: callID,
            toolName,
            input,
            sessionId: appSessionId,
            timestamp: now,
          });

          // Emit tool result when state has output/error.
          const hasResult =
            state !== null &&
            ('output' in state || 'error' in state || status === 'done' || status === 'completed');
          if (hasResult) {
            const output = state?.output ?? state?.error ?? null;
            const isError = Boolean(state?.error) || status === 'error' || status === 'failed';
            ws.send({
              type: 'chat.tool_result',
              toolCallId: callID,
              output,
              isError,
              sessionId: appSessionId,
              timestamp: now,
            });
          }
        }
        break;
      }

      // Step finish
      if (partType === 'step-finish') {
        ws.send({
          type: 'session.status',
          provider: 'opencode',
          isProcessing: false,
          sessionId: appSessionId,
          timestamp: now,
        });
        break;
      }

      break;
    }

    default:
      // Ignore other event types (session.updated, file.edited, etc.)
      break;
  }
}

// ---------------------------------------------------------------------------
// Exports for session management compatibility
// ---------------------------------------------------------------------------

/**
 * Check if an opencode serve instance is running for a directory.
 */
export function hasServeInstance(directory: string): boolean {
  return instances.has(directory);
}

/**
 * Write MCP config before session creation.
 */
export async function prepareMcpConfig(directory: string): Promise<void> {
  try {
    const mcpCount = await writeOpencodeMcpConfig(directory);
    if (mcpCount > 0) {
      console.log(
        `[OpenCode Serve] Injected ${mcpCount} MCP server(s) for session in ${directory}`
      );
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[OpenCode Serve] Failed to write MCP config: ${message}`);
  }
}
