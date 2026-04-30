/**
 * Permission approval and tool permission handling
 */

import * as crypto from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';

import { createLogger } from '@server/utils/logger';
import { isPlainRecord } from '@shared/utils/record';

const log = createLogger(import.meta.url);

// Type definitions
export interface WaitForApprovalOptions {
  signal?: AbortSignal;
  onCancel?: (reason: string) => void;
}

export interface ApprovalDecision {
  allow?: boolean;
  cancelled?: boolean;
  message?: string;
  updatedInput?: unknown;
  rememberEntry?: string;
}

export interface FileDecision {
  behavior: 'allow' | 'deny';
  message?: string;
  reason?: string;
  updated_input?: unknown;
}

export interface FilePermissionRequest {
  request_id: string;
  session_id: string;
  tool_name: string;
  tool_input: unknown;
  cwd?: string;
  timestamp: number;
  timestamp_iso: string;
}

// In-memory registry of pending tool approvals keyed by requestId.
// This does not persist approvals or share across processes; it exists so the
// SDK can pause tool execution while the UI decides what to do.
const pendingToolApprovals = new Map<string, (decision: ApprovalDecision) => void>();

// Parallel metadata registry so we can re-emit pending permission.request events
// after page refresh, WebSocket reconnect, or session switching.
// Maps sessionId → array of pending request metadata.
export interface PendingRequestMeta {
  requestId: string;
  sessionId: string;
  toolName: string;
  input: unknown;
}

const pendingRequestMetadata = new Map<string, PendingRequestMeta[]>();

/**
 * Register metadata for a pending tool approval so it can be re-emitted later.
 */
function registerPendingRequest(meta: PendingRequestMeta): void {
  const list = pendingRequestMetadata.get(meta.sessionId) || [];
  list.push(meta);
  pendingRequestMetadata.set(meta.sessionId, list);
}

/**
 * Remove metadata for a resolved/cancelled pending request.
 */
function unregisterPendingRequest(requestId: string): void {
  for (const [sessionId, list] of pendingRequestMetadata.entries()) {
    const filtered = list.filter((m) => m.requestId !== requestId);
    if (filtered.length === 0) {
      pendingRequestMetadata.delete(sessionId);
    } else if (filtered.length !== list.length) {
      pendingRequestMetadata.set(sessionId, filtered);
    }
  }
}

/**
 * Get all pending permission requests for a given session.
 * Used to re-emit permission.request events on reconnect.
 */
function getPendingPermissionRequests(sessionId: string): PendingRequestMeta[] {
  return pendingRequestMetadata.get(sessionId) || [];
}

/**
 * Wait for a UI approval decision, honoring SDK cancellation.
 * This does not auto-approve or auto-deny; it only resolves with UI input,
 * and it cleans up the pending map to avoid leaks, introduced to prevent
 * replying after the SDK cancels the control request.
 */
function waitForToolApproval(
  requestId: string,
  options: WaitForApprovalOptions = {}
): Promise<ApprovalDecision | null> {
  const { signal, onCancel } = options;

  return new Promise((resolve) => {
    let settled = false;

    const finalize = (decision: ApprovalDecision | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(decision);
    };

    const cleanup = () => {
      pendingToolApprovals.delete(requestId);
      unregisterPendingRequest(requestId);
      if (signal && abortHandler) {
        signal.removeEventListener('abort', abortHandler);
      }
    };

    const abortHandler = () => {
      // If the SDK cancels the control request, stop waiting to avoid
      // replying after the process is no longer ready for writes.
      onCancel?.('cancelled');
      finalize({ cancelled: true });
    };

    if (signal) {
      if (signal.aborted) {
        onCancel?.('cancelled');
        finalize({ cancelled: true });
        return;
      }
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    pendingToolApprovals.set(requestId, (decision: ApprovalDecision) => {
      finalize(decision);
    });
  });
}

/**
 * Resolve a pending approval. This does not validate the decision payload;
 * validation and tool matching remain in canUseTool, which keeps this as a
 * lightweight WebSocket -> SDK relay.
 */
function resolveToolApproval(requestId: string, decision: ApprovalDecision): void {
  const resolver = pendingToolApprovals.get(requestId);
  if (resolver) {
    resolver(decision);
  }
}

// AI Master workspace for file-based permission hooks
const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');

const FILE_PERMISSION_POLL_INTERVAL_MS = 500;

/**
 * Generate a unique request ID for file-based permissions
 */
function generateFileRequestId(sessionId: string, toolUseId: string): string {
  const combined = `${sessionId || 'unknown'}_${toolUseId || Date.now()}`;
  return crypto.createHash('sha256').update(combined).digest('hex').slice(0, 16);
}

/**
 * Write a pending permission request to the file system
 */
async function writePendingPermission(
  requestId: string,
  sessionId: string,
  toolName: string,
  toolInput: unknown,
  cwd?: string
): Promise<string> {
  const permissionsDir = path.join(AI_MASTER_WORKSPACE, 'permissions', 'pending');
  await fs.mkdir(permissionsDir, { recursive: true });

  const pendingFile = path.join(permissionsDir, `${requestId}.json`);
  const latestFile = path.join(AI_MASTER_WORKSPACE, 'permissions', 'latest-pending.json');

  const requestData: FilePermissionRequest = {
    request_id: requestId,
    session_id: sessionId,
    tool_name: toolName,
    tool_input: toolInput,
    cwd: cwd,
    timestamp: Date.now() / 1000,
    timestamp_iso: new Date().toISOString(),
  };

  await fs.writeFile(pendingFile, JSON.stringify(requestData, null, 2), 'utf8');
  await fs.writeFile(latestFile, JSON.stringify(requestData, null, 2), 'utf8');

  log.debug(`Wrote pending request: ${requestId}`);
  return pendingFile;
}

/**
 * Wait for a decision file from AI Master, polling indefinitely until
 * a decision arrives or the signal is aborted.
 */
async function waitForFileDecision(
  requestId: string,
  signal?: AbortSignal
): Promise<FileDecision | null> {
  const decisionsDir = path.join(AI_MASTER_WORKSPACE, 'permissions', 'decisions');
  await fs.mkdir(decisionsDir, { recursive: true });

  const decisionFile = path.join(decisionsDir, `${requestId}.json`);
  const pendingFile = path.join(AI_MASTER_WORKSPACE, 'permissions', 'pending', `${requestId}.json`);

  while (!signal?.aborted) {
    try {
      const content = await fs.readFile(decisionFile, 'utf8');
      const decision: FileDecision = JSON.parse(content);

      // Clean up files
      try {
        await fs.unlink(decisionFile);
      } catch {
        /* ignore */
      }
      try {
        await fs.unlink(pendingFile);
      } catch {
        /* ignore */
      }

      log.debug(`Decision received: ${requestId} -> ${decision.behavior}`);
      return decision;
    } catch {
      // File doesn't exist yet, keep waiting
    }

    await new Promise((resolve) => setTimeout(resolve, FILE_PERMISSION_POLL_INTERVAL_MS));
  }

  // Aborted - clean up pending file
  try {
    await fs.unlink(pendingFile);
  } catch {
    /* ignore */
  }

  log.debug(`Cancelled waiting for decision: ${requestId}`);
  return null;
}

/**
 * Wait for file-based approval from AI Master
 * This function writes a pending permission file and waits for a decision file
 */
async function waitForFileBasedApproval(
  requestId: string,
  sessionId: string,
  toolName: string,
  toolInput: unknown,
  cwd?: string,
  options: WaitForApprovalOptions = {}
): Promise<ApprovalDecision | null> {
  const { signal, onCancel } = options;

  // Write the pending request
  await writePendingPermission(requestId, sessionId, toolName, toolInput, cwd);

  if (signal?.aborted) {
    onCancel?.('cancelled');
    return { cancelled: true };
  }

  const abortHandler = () => {
    onCancel?.('cancelled');
  };

  if (signal) {
    signal.addEventListener('abort', abortHandler, { once: true });
  }

  try {
    // Poll for the decision; pass the signal so the loop stops on abort
    const decision = await waitForFileDecision(requestId, signal);

    if (signal?.aborted) {
      return { cancelled: true };
    }

    if (!decision) {
      // Cancelled via signal
      return { cancelled: true };
    }

    // Convert file decision format to SDK format
    return {
      allow: decision.behavior === 'allow',
      message: decision.message || decision.reason,
      updatedInput: decision.updated_input,
    };
  } finally {
    if (signal) {
      signal.removeEventListener('abort', abortHandler);
    }
  }
}

/**
 * Match stored permission entries against a tool + input combo.
 * This only supports exact tool names and the Bash(command:*) shorthand
 * used by the UI; it intentionally does not implement full glob semantics,
 * introduced to stay consistent with the UI's "Allow rule" format.
 */
function matchesToolPermission(entry: string, toolName: string, input: unknown): boolean {
  if (!entry || !toolName) {
    return false;
  }

  if (entry === toolName) {
    return true;
  }

  // Facade tool: match against the action name inside input
  // Entry format: "ccui_action(action_name)" or legacy full tool name
  if (toolName === 'mcp__claude-code-ui__ccui_action') {
    // Parse action from input
    let actionName = '';
    if (isPlainRecord(input) && typeof input.action === 'string') {
      actionName = input.action;
    }
    if (!actionName) return false;

    // Match entry like "ccui_action(new_session)" or "ccui_action(mem_*)"
    const facadeMatch = entry.match(/^ccui_action\((.+)\)$/);
    if (facadeMatch) {
      const pattern = facadeMatch[1];
      if (pattern.endsWith('*')) {
        return actionName.startsWith(pattern.slice(0, -1));
      }
      return actionName === pattern;
    }

    // Also match legacy full tool names mapped to facade actions
    // e.g. entry "mcp__claude-code-ui__create_session" matches action "new_session"
    if (entry.startsWith('mcp__claude-code-ui__')) {
      const legacyAction = entry.slice('mcp__claude-code-ui__'.length);
      return actionName === legacyAction;
    }

    return false;
  }

  const bashMatch = entry.match(/^Bash\((.+):\*\)$/);
  if (toolName === 'Bash' && bashMatch) {
    const allowedPrefix = bashMatch[1];
    let command = '';

    if (typeof input === 'string') {
      command = input.trim();
    } else if (isPlainRecord(input) && typeof input.command === 'string') {
      command = input.command.trim();
    }

    if (!command) {
      return false;
    }

    return command.startsWith(allowedPrefix);
  }

  return false;
}

export {
  waitForToolApproval,
  resolveToolApproval,
  registerPendingRequest,
  getPendingPermissionRequests,
  generateFileRequestId,
  writePendingPermission,
  waitForFileDecision,
  waitForFileBasedApproval,
  matchesToolPermission,
};
