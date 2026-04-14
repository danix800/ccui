/**
 * Tool execution and permission handling for Claude SDK
 * Handles canUseTool callbacks and permission evaluation
 */

import {
  waitForToolApproval,
  registerPendingRequest,
  generateFileRequestId,
  waitForFileBasedApproval,
  matchesToolPermission,
} from '@server/claude-sdk/permission-approval';
import {
  resetQueryTimeout,
  suspendQueryTimeout,
  resumeQueryTimeout,
} from '@server/claude-sdk/persistent-queries';
import { updateSessionStatus } from '@server/claude-sdk/session-management';
import { createRequestId } from '@server/claude-sdk/utilities';
import { notifyAskUserQuestion, notifyPermissionRequest } from '@server/notifications/events';
import { extractToolInputSummary } from '@server/notifications/formatters';
import { evaluator as permissionEvaluator } from '@server/permission-evaluator';
import { createLogger } from '@server/utils/logger';

import type { ClaudeOptions, SDKOptions, MessageWriter } from '@server/claude-sdk/core';
import type { ToolInput } from '@server/permission-evaluator';
import type { WebSocket } from 'ws';

const log = createLogger(import.meta.url);

// Combined writer type that accepts both WebSocket and MessageWriter
type WriterType = (WebSocket | MessageWriter) & {
  getSessionId?: () => string | null;
  send?: (data: unknown) => void;
  setSessionId?: (id: string) => void;
};

// Type definitions
export interface CanUseToolCallbackParams {
  sdkOptions: SDKOptions;
  options: ClaudeOptions;
  ws: WriterType;
  getSessionId: () => string | null;
}

export interface CanUseToolResult {
  behavior: 'allow' | 'deny';
  updatedInput?: unknown;
  message?: string;
}

export interface PermissionDecision {
  allow?: boolean;
  cancelled?: boolean;
  message?: string;
  updatedInput?: unknown;
  rememberEntry?: string;
}

export interface HandlePermissionParams {
  safeToolName: string;
  input: unknown;
  currentSessionId: string | null;
  requestId: string;
  options?: ClaudeOptions;
  ws: WriterType;
  context?: { signal?: AbortSignal };
}

export interface HandleUIPermissionParams extends HandlePermissionParams {
  sdkOptions: SDKOptions;
}

type CanUseToolContext = { signal?: AbortSignal } | undefined;

function sendEvent(ws: WriterType, payload: unknown): void {
  ws.send?.(payload);
}

function toPermissionToolInput(input: unknown): ToolInput | string {
  if (typeof input === 'string') {
    return input;
  }
  if (input && typeof input === 'object') {
    return input as ToolInput;
  }
  return {};
}

/**
 * Harness engineering tools that are auto-allowed for all sessions
 * These allow Generator/Evaluator sessions to track features and submit artifacts
 */
const HARNESS_SESSION_TOOLS = [
  'mcp__claude-code-ui__create_feature_list',
  'mcp__claude-code-ui__update_feature',
  'mcp__claude-code-ui__get_feature_list',
  'mcp__claude-code-ui__get_feature_stats',
  'mcp__claude-code-ui__submit_completion',
  'mcp__claude-code-ui__submit_evaluation',
  'mcp__claude-code-ui__get_artifact',
  'mcp__claude-code-ui__query_observability',
];

/**
 * AI Master orchestration tools that are auto-allowed
 * These tools allow AI Master to manage sessions without circular permission dependencies
 */
const AI_MASTER_ORCHESTRATION_TOOLS = [
  // Project and session management
  'mcp__claude-code-ui__list_projects',
  'mcp__claude-code-ui__add_project',
  'mcp__claude-code-ui__delete_project',
  'mcp__claude-code-ui__list_sessions',
  'mcp__claude-code-ui__get_session_messages',
  'mcp__claude-code-ui__get_active_sessions',
  'mcp__claude-code-ui__create_session',
  'mcp__claude-code-ui__send_message',
  'mcp__claude-code-ui__abort_session',
  'mcp__claude-code-ui__delete_session',
  // Permission management
  'mcp__claude-code-ui__get_pending_permissions',
  'mcp__claude-code-ui__respond_to_permission',
  // Cross-session coordination
  'mcp__claude-code-ui__report_to_master',
  'mcp__claude-code-ui__get_pending_reports',
  'mcp__claude-code-ui__mark_report_handled',
  'mcp__claude-code-ui__get_message_stats',
  'mcp__claude-code-ui__set_session_summary',
  // Task orchestration
  'mcp__claude-code-ui__create_orchestration_task',
  'mcp__claude-code-ui__update_orchestration_task',
  'mcp__claude-code-ui__list_orchestration_tasks',
  'mcp__claude-code-ui__get_ready_tasks',
  'mcp__claude-code-ui__get_orchestration_stats',
  // MCP resource reading (safe read-only operations)
  'ListMcpResourcesTool',
  'ReadMcpResourceTool',
  // Notebook management
  'mcp__claude-code-ui__list_notebooks',
  'mcp__claude-code-ui__get_notebook',
  'mcp__claude-code-ui__create_notebook',
  'mcp__claude-code-ui__update_notebook',
  'mcp__claude-code-ui__delete_notebook',
  // Harness engineering tools
  ...HARNESS_SESSION_TOOLS,
];

/**
 * Checks if the working directory indicates an AI Master session
 */
export function isAIMasterSession(cwd?: string): boolean {
  return cwd?.includes('.claude-code-ui/ai-master') ?? false;
}

/**
 * Gets the AI Master orchestration tools list
 */
export function getAIMasterOrchestrationTools(): string[] {
  return [...AI_MASTER_ORCHESTRATION_TOOLS];
}

/**
 * Gets the harness session tools list
 */
export function getHarnessTools(): string[] {
  return [...HARNESS_SESSION_TOOLS];
}

/**
 * Creates a canUseTool callback for the SDK
 * This gates tool usage with explicit UI approval when not auto-approved
 */
export function createCanUseToolCallback({
  sdkOptions,
  options,
  ws,
  getSessionId,
}: CanUseToolCallbackParams): (
  toolName: string,
  input: unknown,
  context?: CanUseToolContext
) => Promise<CanUseToolResult> {
  return async (
    toolName: string,
    input: unknown,
    context?: CanUseToolContext
  ): Promise<CanUseToolResult> => {
    // Debug log to track permission mode
    log.debug(`canUseTool Tool: ${toolName}, permissionMode: ${sdkOptions.permissionMode}`);

    // Reset keep-alive timeout: the CLI is alive and actively requesting
    // permission. Without this reset, the idle timer can fire while we wait
    // for user approval in the UI, closing the stdin stream and causing
    // "Stream closed" errors on the next control request.
    const activeSessionId = getSessionId();
    if (activeSessionId) {
      const sessionKey = `${sdkOptions.cwd || 'global'}-${activeSessionId}`;
      resetQueryTimeout(sessionKey);
    }

    // AskUserQuestion always requires interactive UI input from the user.
    // Route it directly to the UI permission flow so the frontend can collect
    // the user's answers and return them via updatedInput.
    if (toolName === 'AskUserQuestion') {
      log.debug('AskUserQuestion detected - routing to UI for user input');
      const requestId = createRequestId();
      // Prefer the per-session closure over the shared writer's sessionId.
      // The writer is shared across all sessions on the same WebSocket connection,
      // so ws.getSessionId() may return a different session's ID.
      const currentSessionId =
        getSessionId() ||
        (ws.getSessionId && typeof ws.getSessionId === 'function' ? ws.getSessionId() : null);

      if (currentSessionId) {
        updateSessionStatus(currentSessionId, 'waiting_input');
      }

      return handleUIPermission({
        safeToolName: toolName,
        input,
        currentSessionId,
        requestId,
        sdkOptions,
        ws,
        context,
      });
    }

    // Bypass mode - allow all tools without checking
    if (sdkOptions.permissionMode === 'bypassPermissions') {
      log.debug(`BYPASS: ${toolName} - bypassPermissions mode active`);
      return { behavior: 'allow', updatedInput: input };
    }

    // Check if tool is in disallowed list
    const isDisallowed = (sdkOptions.disallowedTools || []).some((entry) =>
      matchesToolPermission(entry, toolName, input)
    );
    if (isDisallowed) {
      return { behavior: 'deny', message: 'Tool disallowed by settings' };
    }

    // Check if tool is in allowed list
    const isAllowed = (sdkOptions.allowedTools || []).some((entry) =>
      matchesToolPermission(entry, toolName, input)
    );
    if (isAllowed) {
      return { behavior: 'allow', updatedInput: input };
    }

    // Auto-evaluate using permission policy (for AI Master sessions)
    // This allows safe read-only operations without user intervention
    const permissionPolicy = options.permissionPolicy || { mode: 'manual' };
    if (permissionPolicy.mode && permissionPolicy.mode !== 'manual') {
      const evalResult = permissionEvaluator.evaluate(
        toolName,
        toPermissionToolInput(input),
        permissionPolicy
      );

      // Prefer per-session closure over shared writer (see AskUserQuestion comment above)
      const evalSessionId =
        getSessionId() ||
        (ws.getSessionId && typeof ws.getSessionId === 'function' ? ws.getSessionId() : null);

      if (evalResult.decision === 'allow') {
        log.debug(`PermissionEval ALLOW: ${toolName} - ${evalResult.reason}`);
        sendEvent(ws, {
          type: 'claude-permission-auto-allowed',
          toolName,
          reason: evalResult.reason,
          sessionId: evalSessionId,
        });
        return { behavior: 'allow', updatedInput: input };
      }

      if (evalResult.decision === 'deny') {
        log.debug(`PermissionEval DENY: ${toolName} - ${evalResult.reason}`);
        sendEvent(ws, {
          type: 'claude-permission-auto-denied',
          toolName,
          reason: evalResult.reason,
          sessionId: evalSessionId,
        });
        return { behavior: 'deny', message: evalResult.reason };
      }

      // decision === 'ask_user' falls through to the user approval flow below
      log.debug(`PermissionEval ASK_USER: ${toolName} - ${evalResult.reason}`);
    }

    const requestId = createRequestId();

    // Prefer the per-session closure over the shared writer's sessionId.
    // The writer is shared across all sessions on the same WebSocket connection,
    // so ws.getSessionId() may return a different session's ID when multiple
    // sessions run concurrently. The closure's getSessionId() is always scoped
    // to the correct session. Fall back to ws.getSessionId() only when the
    // closure returns null (e.g. persistent Query before session creation).
    const currentSessionId =
      getSessionId() ||
      (ws.getSessionId && typeof ws.getSessionId === 'function' ? ws.getSessionId() : null);

    log.debug(
      `Tool permission request: toolName=${toolName}, sessionId=${currentSessionId}, input=${JSON.stringify(input).slice(0, 100)}`
    );

    // Update session status to waiting_input
    if (currentSessionId) {
      updateSessionStatus(currentSessionId, 'waiting_input');
    }

    // Ensure toolName is valid and not empty
    const safeToolName =
      toolName && typeof toolName === 'string' && toolName.trim() ? toolName.trim() : 'UnknownTool';

    log.info(`Requesting permission for tool: "${safeToolName}" (original: "${toolName}")`);

    // Check if file-based permission hook is enabled (for AI Master managed sessions)
    if ((options as { enablePermissionHook?: boolean } | null | undefined)?.enablePermissionHook) {
      const result = await handleFileBasedPermission({
        safeToolName,
        input,
        currentSessionId,
        requestId,
        options,
        ws,
        context,
      });

      if (result) {
        return result;
      }
      // Fall through to UI-based approval if file hook times out
    }

    // UI-based permission approval
    return handleUIPermission({
      safeToolName,
      input,
      currentSessionId,
      requestId,
      sdkOptions,
      ws,
      context,
    });
  };
}

/**
 * Handles file-based permission approval (for AI Master managed sessions)
 */
async function handleFileBasedPermission({
  safeToolName,
  input,
  currentSessionId,
  requestId,
  options,
  ws,
  context,
}: HandlePermissionParams): Promise<CanUseToolResult | null> {
  log.debug(`Using file-based permission hook for: ${safeToolName}`);

  const fileRequestId = generateFileRequestId(currentSessionId!, requestId);

  // Notify UI that a permission is pending (for monitoring)
  sendEvent(ws, {
    type: 'claude-permission-request',
    requestId: fileRequestId,
    toolName: safeToolName,
    input,
    sessionId: currentSessionId,
    fileBasedHook: true,
  });

  // Suspend the idle timeout while waiting for AI Master's file-based decision.
  if (currentSessionId) {
    const sessionKey = `${options?.cwd || 'global'}-${currentSessionId}`;
    suspendQueryTimeout(sessionKey);
  }

  // Wait for file-based decision from AI Master
  const fileDecision = await waitForFileBasedApproval(
    fileRequestId,
    currentSessionId!,
    safeToolName,
    input,
    options?.cwd,
    {
      signal: context?.signal,
      onCancel: (reason: string) => {
        sendEvent(ws, {
          type: 'claude-permission-cancelled',
          requestId: fileRequestId,
          reason,
          sessionId: currentSessionId,
        });
      },
    }
  );

  // Restore session status
  if (currentSessionId) {
    updateSessionStatus(currentSessionId, 'running');
    // Resume the idle timeout now that the decision has been received.
    const sessionKey = `${options?.cwd || 'global'}-${currentSessionId}`;
    resumeQueryTimeout(sessionKey);
  }

  if (!fileDecision) {
    // Cancelled via signal - fall back to normal permission flow
    log.debug('File-based hook cancelled, falling back to UI flow');

    // Cancel the file-based request so UI can remove it from pending list
    sendEvent(ws, {
      type: 'claude-permission-cancelled',
      requestId: fileRequestId,
      reason: 'cancelled_fallback_to_ui',
      sessionId: currentSessionId,
    });

    return null; // Fall through to UI-based approval
  }

  if (fileDecision.cancelled) {
    return { behavior: 'deny', message: 'Permission request cancelled' };
  }

  if (fileDecision.allow) {
    return { behavior: 'allow', updatedInput: fileDecision.updatedInput ?? input };
  }

  return { behavior: 'deny', message: fileDecision.message ?? 'AI Master denied tool use' };
}

/**
 * Handles UI-based permission approval
 */
async function handleUIPermission({
  safeToolName,
  input,
  currentSessionId,
  requestId,
  sdkOptions,
  ws,
  context,
}: HandleUIPermissionParams): Promise<CanUseToolResult> {
  sendEvent(ws, {
    type: 'claude-permission-request',
    requestId,
    toolName: safeToolName,
    input,
    sessionId: currentSessionId,
  });

  // Register metadata so the request can be re-emitted on reconnect/refresh
  if (currentSessionId) {
    registerPendingRequest({
      requestId,
      sessionId: currentSessionId,
      toolName: safeToolName,
      input,
    });
  }

  // Fire push notification for permission request (non-blocking)
  if (currentSessionId) {
    if (safeToolName === 'AskUserQuestion') {
      // Send interactive card via Stream robot (with option buttons)
      const questions = extractAskUserQuestions(input);
      if (questions.length > 0) {
        notifyAskUserQuestion(
          currentSessionId,
          sdkOptions.cwd || process.cwd(),
          requestId,
          questions
        );
      }
    }
    // Always send webhook text notification (all tools including AskUserQuestion)
    const inputSummary = extractToolInputSummary(safeToolName, input);
    notifyPermissionRequest(
      currentSessionId,
      sdkOptions.cwd || process.cwd(),
      safeToolName,
      inputSummary || undefined,
      requestId
    );
  }

  // Suspend the idle timeout while waiting for human interaction.
  // The wait duration is unbounded (user may step away) and must not
  // count towards the keep-alive timer.
  if (currentSessionId) {
    const sessionKey = `${sdkOptions.cwd || 'global'}-${currentSessionId}`;
    suspendQueryTimeout(sessionKey);
  }

  // Wait for the UI; if the SDK cancels, notify the UI so it can dismiss the banner.
  // This does not retry or resurface the prompt; it just reflects the cancellation.
  const decision = await waitForToolApproval(requestId, {
    signal: context?.signal,
    onCancel: (reason: string) => {
      sendEvent(ws, {
        type: 'claude-permission-cancelled',
        requestId,
        reason,
        sessionId: currentSessionId,
      });
    },
  });

  // Restore session status to running after getting response
  if (currentSessionId) {
    updateSessionStatus(currentSessionId, 'running');
    // Resume the idle timeout now that the human interaction is over.
    const sessionKey = `${sdkOptions.cwd || 'global'}-${currentSessionId}`;
    resumeQueryTimeout(sessionKey);
  }

  if (!decision) {
    // This should not normally happen (only if signal aborted without cancelled flag)
    return { behavior: 'deny', message: 'Permission request cancelled' };
  }

  if (decision.cancelled) {
    return { behavior: 'deny', message: 'Permission request cancelled' };
  }

  if (decision.allow) {
    // rememberEntry only updates this run's in-memory allowlist to prevent
    // repeated prompts in the same session; persistence is handled by the UI.
    if (decision.rememberEntry && typeof decision.rememberEntry === 'string') {
      if (!sdkOptions.allowedTools!.includes(decision.rememberEntry)) {
        sdkOptions.allowedTools!.push(decision.rememberEntry);
      }
      if (Array.isArray(sdkOptions.disallowedTools)) {
        sdkOptions.disallowedTools = sdkOptions.disallowedTools.filter(
          (entry) => entry !== decision.rememberEntry
        );
      }
    }
    return { behavior: 'allow', updatedInput: decision.updatedInput ?? input };
  }

  return { behavior: 'deny', message: decision.message ?? 'User denied tool use' };
}

/**
 * Extract question data from AskUserQuestion tool input.
 */
function extractAskUserQuestions(
  input: unknown
): Array<{ question: string; options?: Array<{ label: string; description?: string }> }> {
  if (!input || typeof input !== 'object') return [];
  const obj = input as Record<string, unknown>;
  const questions = obj.questions;
  if (!Array.isArray(questions)) return [];
  return questions
    .filter(
      (q): q is Record<string, unknown> =>
        q != null && typeof q === 'object' && typeof q.question === 'string'
    )
    .map((q) => ({
      question: q.question as string,
      options: Array.isArray(q.options)
        ? q.options
            .filter((o): o is Record<string, unknown> => o != null && typeof o === 'object')
            .map((o) => ({
              label: String(o.label || ''),
              description: o.description ? String(o.description) : undefined,
            }))
        : undefined,
    }));
}
