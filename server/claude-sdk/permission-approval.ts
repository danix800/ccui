/**
 * Permission approval and tool permission handling
 */

import * as crypto from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';

// Type definitions
export interface WaitForApprovalOptions {
  timeoutMs?: number;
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

// Default approval timeout kept under the SDK's 60s control timeout.
// This does not change SDK limits; it only defines how long we wait for the UI,
// introduced to avoid hanging the run when no decision arrives.
const TOOL_APPROVAL_TIMEOUT_MS =
  parseInt(process.env.CLAUDE_TOOL_APPROVAL_TIMEOUT_MS || '55000', 10) || 55000;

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
  const { timeoutMs = TOOL_APPROVAL_TIMEOUT_MS, signal, onCancel } = options;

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
      clearTimeout(timeout);
      if (signal && abortHandler) {
        signal.removeEventListener('abort', abortHandler);
      }
    };

    // Timeout is local to this process; it does not override SDK timing.
    // It exists to prevent the UI prompt from lingering indefinitely.
    const timeout = setTimeout(() => {
      onCancel?.('timeout');
      finalize(null);
    }, timeoutMs);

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

// File-based permission timeout (slightly less than hook timeout)
const FILE_PERMISSION_TIMEOUT_MS =
  parseInt(process.env.FILE_PERMISSION_TIMEOUT_MS || '55000', 10) || 55000;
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

  console.log(`[FilePermission] Wrote pending request: ${requestId}`);
  return pendingFile;
}

/**
 * Wait for a decision file from AI Master
 */
async function waitForFileDecision(
  requestId: string,
  timeoutMs: number = FILE_PERMISSION_TIMEOUT_MS
): Promise<FileDecision | null> {
  const decisionsDir = path.join(AI_MASTER_WORKSPACE, 'permissions', 'decisions');
  await fs.mkdir(decisionsDir, { recursive: true });

  const decisionFile = path.join(decisionsDir, `${requestId}.json`);
  const pendingFile = path.join(AI_MASTER_WORKSPACE, 'permissions', 'pending', `${requestId}.json`);

  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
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

      console.log(`[FilePermission] Decision received: ${requestId} -> ${decision.behavior}`);
      return decision;
    } catch {
      // File doesn't exist yet, keep waiting
    }

    await new Promise((resolve) => setTimeout(resolve, FILE_PERMISSION_POLL_INTERVAL_MS));
  }

  // Timeout - clean up pending file
  try {
    await fs.unlink(pendingFile);
  } catch {
    /* ignore */
  }

  console.log(`[FilePermission] Timeout waiting for decision: ${requestId}`);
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
  const { timeoutMs = FILE_PERMISSION_TIMEOUT_MS, signal, onCancel } = options;

  // Write the pending request
  await writePendingPermission(requestId, sessionId, toolName, toolInput, cwd);

  // Create a promise that can be cancelled
  let cancelled = false;
  const abortHandler = () => {
    cancelled = true;
    onCancel?.('cancelled');
  };

  if (signal) {
    if (signal.aborted) {
      onCancel?.('cancelled');
      return { cancelled: true };
    }
    signal.addEventListener('abort', abortHandler, { once: true });
  }

  try {
    // Wait for the decision with polling
    const decision = await waitForFileDecision(requestId, timeoutMs);

    if (cancelled) {
      return { cancelled: true };
    }

    if (!decision) {
      onCancel?.('timeout');
      return null; // Timeout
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
  const isRecord = (value: unknown): value is { [K in string]: unknown } =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

  if (!entry || !toolName) {
    return false;
  }

  if (entry === toolName) {
    return true;
  }

  const bashMatch = entry.match(/^Bash\((.+):\*\)$/);
  if (toolName === 'Bash' && bashMatch) {
    const allowedPrefix = bashMatch[1];
    let command = '';

    if (typeof input === 'string') {
      command = input.trim();
    } else if (isRecord(input) && typeof input.command === 'string') {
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
  generateFileRequestId,
  writePendingPermission,
  waitForFileDecision,
  waitForFileBasedApproval,
  matchesToolPermission,
};
