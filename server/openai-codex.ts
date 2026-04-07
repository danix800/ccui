/**
 * OpenAI Codex SDK Integration
 * =============================
 *
 * This module provides integration with the OpenAI Codex SDK for non-interactive
 * chat sessions. It mirrors the pattern used in claude-sdk.js for consistency.
 *
 * ## Usage
 *
 * - queryCodex(command, options, ws) - Execute a prompt with streaming via WebSocket
 * - abortCodexSession(sessionId) - Cancel an active session
 * - isCodexSessionActive(sessionId) - Check if a session is running
 * - getActiveCodexSessions() - List all active sessions
 */

import { Codex } from '@openai/codex-sdk';

import { transformCodexEvent } from '@server/utils/codexEventTransformer';
import { createLogger } from '@server/utils/logger';
import { mapPermissionModeToCodexOptions } from '@server/utils/permissionModeMapper';

import type { UnknownRecord } from '@shared/models/core/common';

const log = createLogger(import.meta.url);

// Types
interface CodexOptions {
  sessionId?: string;
  cwd?: string;
  projectPath?: string;
  model?: string;
  permissionMode?: string;
}

interface WebSocketLike {
  send: (data: unknown) => void;
  isSSEStreamWriter?: boolean;
  isWebSocketWriter?: boolean;
}

type PermissionMode = Parameters<typeof mapPermissionModeToCodexOptions>[0];

interface CodexThread {
  id?: string | null;
  runStreamed: (command: string) => Promise<{ events: AsyncIterable<CodexEvent> }>;
}

type CodexEvent = {
  type: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
} & UnknownRecord;

interface CodexSessionInfo {
  thread: CodexThread;
  codex: Codex;
  status: 'running' | 'completed' | 'aborted';
  startedAt: string;
}

// Track active sessions
const activeCodexSessions = new Map<string, CodexSessionInfo>();

/**
 * Execute a Codex query with streaming
 * @param command - The prompt to send
 * @param options - Options including cwd, sessionId, model, permissionMode
 * @param ws - WebSocket connection or response writer
 */
export async function queryCodex(
  command: string,
  options: CodexOptions = {},
  ws: WebSocketLike
): Promise<void> {
  const { sessionId, cwd, projectPath, model, permissionMode = 'default' } = options;

  const workingDirectory = cwd || projectPath || process.cwd();
  const normalizedPermissionMode: PermissionMode =
    permissionMode === 'acceptEdits' || permissionMode === 'bypassPermissions'
      ? permissionMode
      : 'default';
  const { sandboxMode, approvalPolicy } = mapPermissionModeToCodexOptions(normalizedPermissionMode);

  let codex: Codex;
  let thread: CodexThread;
  let currentSessionId = sessionId;

  try {
    // Initialize Codex SDK
    codex = new Codex();

    // Thread options with sandbox and approval settings
    const threadOptions = {
      workingDirectory,
      skipGitRepoCheck: true,
      sandboxMode,
      approvalPolicy,
      model,
    };

    // Start or resume thread
    if (sessionId) {
      thread = codex.resumeThread(sessionId, threadOptions);
    } else {
      thread = codex.startThread(threadOptions);
    }

    // Get the thread ID
    currentSessionId = thread.id || sessionId || `codex-${Date.now()}`;

    // Track the session
    activeCodexSessions.set(currentSessionId || '', {
      thread,
      codex,
      status: 'running',
      startedAt: new Date().toISOString(),
    });

    // Send session created event
    sendMessage(ws, {
      type: 'session.created',
      sessionId: currentSessionId,
      provider: 'codex',
      timestamp: Date.now(),
    });

    // Execute with streaming
    const streamedTurn = await thread.runStreamed(command);

    for await (const event of streamedTurn.events) {
      // Check if session was aborted
      const session = activeCodexSessions.get(currentSessionId || '');
      if (!session || session.status === 'aborted') {
        break;
      }

      if (event.type === 'item.started' || event.type === 'item.updated') {
        continue;
      }

      const transformed = transformCodexEvent(event);

      sendMessage(ws, {
        type: 'codex-response',
        data: transformed,
        sessionId: currentSessionId,
      });

      // Extract and send token usage if available (normalized to match Claude format)
      if (event.type === 'turn.completed' && event.usage) {
        const totalTokens = (event.usage.input_tokens || 0) + (event.usage.output_tokens || 0);
        sendMessage(ws, {
          type: 'token.budget',
          used: totalTokens,
          limit: 200000, // Default context window for Codex models
          remaining: Math.max(0, 200000 - totalTokens),
          sessionId: currentSessionId,
          timestamp: Date.now(),
        });
      }
    }

    // Send completion event
    sendMessage(ws, {
      type: 'codex-complete',
      sessionId: currentSessionId,
      actualSessionId: thread.id,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Codex error', { err: error });

    sendMessage(ws, {
      type: 'codex-error',
      error: message,
      sessionId: currentSessionId,
    });
  } finally {
    // Update session status
    if (currentSessionId) {
      const session = activeCodexSessions.get(currentSessionId || '');
      if (session) {
        session.status = 'completed';
      }
    }
  }
}

/**
 * Abort an active Codex session
 * @param sessionId - Session ID to abort
 * @returns Whether abort was successful
 */
export function abortCodexSession(sessionId: string): boolean {
  const session = activeCodexSessions.get(sessionId);

  if (!session) {
    return false;
  }

  session.status = 'aborted';

  // The SDK doesn't have a direct abort method, but marking status
  // will cause the streaming loop to exit

  return true;
}

/**
 * Check if a session is active
 * @param sessionId - Session ID to check
 * @returns Whether session is active
 */
export function isCodexSessionActive(sessionId: string): boolean {
  const session = activeCodexSessions.get(sessionId);
  return session?.status === 'running';
}

/**
 * Get all active sessions
 * @returns Array of active session info
 */
export function getActiveCodexSessions(): Array<{
  id: string;
  status: string;
  startedAt: string;
}> {
  const sessions: Array<{
    id: string;
    status: string;
    startedAt: string;
  }> = [];

  for (const [id, session] of activeCodexSessions.entries()) {
    if (session.status === 'running') {
      sessions.push({
        id,
        status: session.status,
        startedAt: session.startedAt,
      });
    }
  }

  return sessions;
}

/**
 * Helper to send message via WebSocket or writer
 * @param ws - WebSocket or response writer
 * @param data - Data to send
 */
function sendMessage(ws: WebSocketLike, data: unknown): void {
  try {
    if (ws.isSSEStreamWriter || ws.isWebSocketWriter) {
      // Writer handles stringification (SSEStreamWriter or WebSocketWriter)
      ws.send(data);
    } else if (typeof ws.send === 'function') {
      // Raw WebSocket - stringify here
      ws.send(JSON.stringify(data));
    }
  } catch (_error) {
    log.error('Error sending message', { err: _error });
  }
}

// Clean up old completed sessions periodically
setInterval(
  () => {
    const now = Date.now();
    const maxAge = 30 * 60 * 1000; // 30 minutes

    for (const [id, session] of activeCodexSessions.entries()) {
      if (session.status !== 'running') {
        const startedAt = new Date(session.startedAt).getTime();
        if (now - startedAt > maxAge) {
          activeCodexSessions.delete(id);
        }
      }
    }
  },
  5 * 60 * 1000
); // Every 5 minutes
