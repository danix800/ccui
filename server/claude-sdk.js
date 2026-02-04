/**
 * Claude SDK Integration
 *
 * This module provides SDK-based integration with Claude using the @anthropic-ai/claude-agent-sdk.
 * It mirrors the interface of claude-cli.js but uses the SDK internally for better performance
 * and maintainability.
 *
 * Key features:
 * - Direct SDK integration without child processes
 * - Session management with abort capability
 * - Options mapping between CLI and SDK formats
 * - WebSocket message streaming
 */

import { query } from '@anthropic-ai/claude-agent-sdk';
// Used to mint unique approval request IDs when randomUUID is not available.
// This keeps parallel tool approvals from colliding; it does not add any crypto/security guarantees.
import crypto from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import { CLAUDE_MODELS } from '../shared/modelConstants.js';
import { evaluator as permissionEvaluator } from './permission-evaluator.js';

/**
 * Generate a hash from project path for directory naming.
 * Used to create project-specific storage directories without polluting user projects.
 * @param {string} projectPath - The project path to hash
 * @returns {string} - A 12-character hash
 */
function getProjectHash(projectPath) {
  return crypto.createHash('sha256')
    .update(projectPath)
    .digest('hex')
    .substring(0, 12);
}

/**
 * Get the centralized storage path for a project.
 * All UI-related data is stored under {serverCwd}/.claude-code-ui/projects/{hash}/
 * @param {string} projectPath - The original project path
 * @param {string} subPath - Optional sub-path within the project storage
 * @returns {string} - The centralized storage path
 */
function getProjectStoragePath(projectPath, subPath = '') {
  const hash = getProjectHash(projectPath);
  const basePath = path.join(process.cwd(), '.claude-code-ui', 'projects', hash);
  return subPath ? path.join(basePath, subPath) : basePath;
}

// Session tracking: Map of session IDs to active query instances
const activeSessions = new Map();

// Persistent Query management for browser MCPs
// Based on claude-code-acp-local-repo implementation
const persistentQueries = new Map();
const queryTimeouts = new Map();
const BROWSER_KEEP_ALIVE_MS = parseInt(process.env.BROWSER_SESSION_KEEP_ALIVE_MS, 10) || 300000; // 5 minutes

/**
 * Pushable async iterable: allows you to push items and consume them with for-await.
 * Based on claude-code-acp-local-repo implementation.
 * Useful for bridging push-based and async-iterator-based code.
 */
class Pushable {
  constructor() {
    this.queue = [];
    this.resolvers = [];
    this.done = false;
  }

  push(item) {
    if (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift();
      resolve({ value: item, done: false });
    } else {
      this.queue.push(item);
    }
  }

  end() {
    this.done = true;
    while (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift();
      resolve({ value: undefined, done: true });
    }
  }

  [Symbol.asyncIterator]() {
    return {
      next: () => {
        if (this.queue.length > 0) {
          const value = this.queue.shift();
          return Promise.resolve({ value, done: false });
        }
        if (this.done) {
          return Promise.resolve({ value: undefined, done: true });
        }
        return new Promise((resolve) => {
          this.resolvers.push(resolve);
        });
      },
    };
  }
}

/**
 * Converts a text prompt to SDKUserMessage format
 * Required when using AsyncIterable<SDKUserMessage> as prompt
 * @param {string} text - The user's text message
 * @param {string} sessionId - The session ID
 * @param {Array} imageContentBlocks - Optional array of image content blocks
 * @returns {Object} SDKUserMessage object
 */
function textToSDKUserMessage(text, sessionId, imageContentBlocks = []) {
  // Build content array: images first, then text
  const content = [];

  // Add image content blocks if provided
  if (imageContentBlocks && imageContentBlocks.length > 0) {
    content.push(...imageContentBlocks);
  }

  // Add text content
  if (text) {
    content.push({ type: 'text', text: text });
  }

  return {
    type: 'user',
    message: {
      role: 'user',
      content: content,
    },
    session_id: sessionId,
    parent_tool_use_id: null,
  };
}

/**
 * Checks if MCP servers include browser-related MCPs
 * @param {Object} mcpServers - MCP servers configuration
 * @returns {boolean} True if browser MCP is detected
 */
function hasBrowserMCP(mcpServers) {
  if (!mcpServers) return false;
  return Object.keys(mcpServers).some(name =>
    name.toLowerCase().includes('playwright') ||
    name.toLowerCase().includes('browser') ||
    name.toLowerCase().includes('puppeteer')
  );
}

/**
 * Gets a persistent Query for browser MCPs
 * @param {string} sessionKey - Session identifier
 * @returns {Object|null} Persistent Query wrapper or null
 */
function getPersistentQuery(sessionKey) {
  return persistentQueries.get(sessionKey);
}

/**
 * Creates or updates a persistent Query for browser MCPs
 * @param {string} sessionKey - Session identifier
 * @param {Object} queryInstance - Query instance from SDK
 * @param {Pushable} input - Pushable input stream
 * @param {Object} sdkOptions - SDK options
 */
function createPersistentQuery(sessionKey, queryInstance, input, sdkOptions) {
  const wrapper = {
    query: queryInstance,
    input: input,
    options: sdkOptions,
    createdAt: Date.now(),
    lastUsed: Date.now(),
    isActive: true,
    messageHandler: null // Will be set by the message processing loop
  };

  persistentQueries.set(sessionKey, wrapper);
  resetQueryTimeout(sessionKey);

  console.log(`🔒 Created persistent Query for browser MCP session: ${sessionKey}`);
  return wrapper;
}

/**
 * Resets the timeout for a persistent Query
 * @param {string} sessionKey - Session identifier
 */
function resetQueryTimeout(sessionKey) {
  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey));
  }

  const timeout = setTimeout(() => {
    closePersistentQuery(sessionKey);
  }, BROWSER_KEEP_ALIVE_MS);

  queryTimeouts.set(sessionKey, timeout);
}

/**
 * Closes a persistent Query instance
 * @param {string} sessionKey - Session identifier
 */
async function closePersistentQuery(sessionKey) {
  const wrapper = persistentQueries.get(sessionKey);

  if (wrapper) {
    console.log(`🔚 Closing persistent Query for session: ${sessionKey}`);

    // End the input stream
    if (wrapper.input && typeof wrapper.input.end === 'function') {
      wrapper.input.end();
    }

    wrapper.isActive = false;
  }

  persistentQueries.delete(sessionKey);

  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey));
    queryTimeouts.delete(sessionKey);
  }
}

// In-memory registry of pending tool approvals keyed by requestId.
// This does not persist approvals or share across processes; it exists so the
// SDK can pause tool execution while the UI decides what to do.
const pendingToolApprovals = new Map();

// Default approval timeout kept under the SDK's 60s control timeout.
// This does not change SDK limits; it only defines how long we wait for the UI,
// introduced to avoid hanging the run when no decision arrives.
const TOOL_APPROVAL_TIMEOUT_MS = parseInt(process.env.CLAUDE_TOOL_APPROVAL_TIMEOUT_MS, 10) || 55000;

// Generate a stable request ID for UI approval flows.
// This does not encode tool details or get shown to users; it exists so the UI
// can respond to the correct pending request without collisions.
function createRequestId() {
  // if clause is used because randomUUID is not available in older Node.js versions
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return crypto.randomBytes(16).toString('hex');
}

// Wait for a UI approval decision, honoring SDK cancellation.
// This does not auto-approve or auto-deny; it only resolves with UI input,
// and it cleans up the pending map to avoid leaks, introduced to prevent
// replying after the SDK cancels the control request.
function waitForToolApproval(requestId, options = {}) {
  const { timeoutMs = TOOL_APPROVAL_TIMEOUT_MS, signal, onCancel } = options;

  return new Promise(resolve => {
    let settled = false;

    const finalize = (decision) => {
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

    pendingToolApprovals.set(requestId, (decision) => {
      finalize(decision);
    });
  });
}

// Resolve a pending approval. This does not validate the decision payload;
// validation and tool matching remain in canUseTool, which keeps this as a
// lightweight WebSocket -> SDK relay.
function resolveToolApproval(requestId, decision) {
  const resolver = pendingToolApprovals.get(requestId);
  if (resolver) {
    resolver(decision);
  }
}

// AI Master workspace for file-based permission hooks
const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');

// File-based permission timeout (slightly less than hook timeout)
const FILE_PERMISSION_TIMEOUT_MS = parseInt(process.env.FILE_PERMISSION_TIMEOUT_MS, 10) || 55000;
const FILE_PERMISSION_POLL_INTERVAL_MS = 500;

/**
 * Generate a unique request ID for file-based permissions
 */
function generateFileRequestId(sessionId, toolUseId) {
  const combined = `${sessionId || 'unknown'}_${toolUseId || Date.now()}`;
  return crypto.createHash('sha256').update(combined).digest('hex').slice(0, 16);
}

/**
 * Write a pending permission request to the file system
 */
async function writePendingPermission(requestId, sessionId, toolName, toolInput, cwd) {
  const permissionsDir = path.join(AI_MASTER_WORKSPACE, 'permissions', 'pending');
  await fs.mkdir(permissionsDir, { recursive: true });

  const pendingFile = path.join(permissionsDir, `${requestId}.json`);
  const latestFile = path.join(AI_MASTER_WORKSPACE, 'permissions', 'latest-pending.json');

  const requestData = {
    request_id: requestId,
    session_id: sessionId,
    tool_name: toolName,
    tool_input: toolInput,
    cwd: cwd,
    timestamp: Date.now() / 1000,
    timestamp_iso: new Date().toISOString()
  };

  await fs.writeFile(pendingFile, JSON.stringify(requestData, null, 2), 'utf8');
  await fs.writeFile(latestFile, JSON.stringify(requestData, null, 2), 'utf8');

  console.log(`[FilePermission] Wrote pending request: ${requestId}`);
  return pendingFile;
}

/**
 * Wait for a decision file from AI Master
 */
async function waitForFileDecision(requestId, timeoutMs = FILE_PERMISSION_TIMEOUT_MS) {
  const decisionsDir = path.join(AI_MASTER_WORKSPACE, 'permissions', 'decisions');
  await fs.mkdir(decisionsDir, { recursive: true });

  const decisionFile = path.join(decisionsDir, `${requestId}.json`);
  const pendingFile = path.join(AI_MASTER_WORKSPACE, 'permissions', 'pending', `${requestId}.json`);

  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    try {
      const content = await fs.readFile(decisionFile, 'utf8');
      const decision = JSON.parse(content);

      // Clean up files
      try {
        await fs.unlink(decisionFile);
      } catch { /* ignore */ }
      try {
        await fs.unlink(pendingFile);
      } catch { /* ignore */ }

      console.log(`[FilePermission] Decision received: ${requestId} -> ${decision.behavior}`);
      return decision;
    } catch {
      // File doesn't exist yet, keep waiting
    }

    await new Promise(resolve => setTimeout(resolve, FILE_PERMISSION_POLL_INTERVAL_MS));
  }

  // Timeout - clean up pending file
  try {
    await fs.unlink(pendingFile);
  } catch { /* ignore */ }

  console.log(`[FilePermission] Timeout waiting for decision: ${requestId}`);
  return null;
}

/**
 * Wait for file-based approval from AI Master
 * This function writes a pending permission file and waits for a decision file
 */
async function waitForFileBasedApproval(requestId, sessionId, toolName, toolInput, cwd, options = {}) {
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
      updatedInput: decision.updated_input
    };
  } finally {
    if (signal) {
      signal.removeEventListener('abort', abortHandler);
    }
  }
}

// Match stored permission entries against a tool + input combo.
// This only supports exact tool names and the Bash(command:*) shorthand
// used by the UI; it intentionally does not implement full glob semantics,
// introduced to stay consistent with the UI's "Allow rule" format.
function matchesToolPermission(entry, toolName, input) {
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
    } else if (input && typeof input === 'object' && typeof input.command === 'string') {
      command = input.command.trim();
    }

    if (!command) {
      return false;
    }

    return command.startsWith(allowedPrefix);
  }

  return false;
}

/**
 * Maps CLI options to SDK-compatible options format
 * @param {Object} options - CLI options
 * @returns {Object} SDK-compatible options
 */
function mapCliOptionsToSDK(options = {}) {
  const { sessionId, cwd, toolsSettings, permissionMode, permissionPolicy, images } = options;

  // Debug log to verify permissionPolicy is received
  console.log('[mapCliOptionsToSDK] Received permissionPolicy:', JSON.stringify(permissionPolicy));

  const sdkOptions = {};

  // Map working directory
  if (cwd) {
    sdkOptions.cwd = cwd;
  }

  // Map permission mode
  if (permissionMode && permissionMode !== 'default') {
    sdkOptions.permissionMode = permissionMode;
  }

  // Map tool settings
  const settings = toolsSettings || {
    allowedTools: [],
    disallowedTools: [],
    skipPermissions: false
  };

  // Handle tool permissions
  if (settings.skipPermissions && permissionMode !== 'plan') {
    // When skipping permissions, use bypassPermissions mode
    sdkOptions.permissionMode = 'bypassPermissions';
  }

  // Handle permissionPolicy.mode === 'bypass_all' from MCP create_session
  // This allows child sessions to bypass all permission checks when requested
  if (permissionPolicy?.mode === 'bypass_all') {
    sdkOptions.permissionMode = 'bypassPermissions';
    console.log('[PermissionPolicy] bypass_all mode enabled - all permissions will be auto-approved');
  }

  // Map allowed tools (always set to avoid implicit "allow all" defaults).
  // This does not grant permissions by itself; it just configures the SDK,
  // introduced because leaving it undefined made the SDK treat it as "all tools allowed."
  let allowedTools = [...(settings.allowedTools || [])];

  // Add plan mode default tools
  if (permissionMode === 'plan') {
    const planModeTools = ['Read', 'Task', 'exit_plan_mode', 'TodoRead', 'TodoWrite', 'WebFetch', 'WebSearch'];
    for (const tool of planModeTools) {
      if (!allowedTools.includes(tool)) {
        allowedTools.push(tool);
      }
    }
  }

  sdkOptions.allowedTools = allowedTools;

  // Map disallowed tools (always set so the SDK doesn't treat "undefined" as permissive).
  // This does not override allowlists; it only feeds the canUseTool gate.
  sdkOptions.disallowedTools = settings.disallowedTools || [];

  // Map model - check environment variable first, then options, then default
  // Valid models: sonnet, opus, haiku, opusplan, sonnet[1m]
  const defaultModel = process.env.CLAUDE_DEFAULT_MODEL || CLAUDE_MODELS.DEFAULT;
  sdkOptions.model = options.model || defaultModel;
  console.log(`Using model: ${sdkOptions.model}`);

  // Map system prompt configuration
  sdkOptions.systemPrompt = {
    type: 'preset',
    preset: 'claude_code'  // Required to use CLAUDE.md
  };

  // Map setting sources for CLAUDE.md loading
  // This loads CLAUDE.md from project, user (~/.config/claude/CLAUDE.md), and local directories
  sdkOptions.settingSources = ['project', 'user', 'local'];

  // Map resume session
  if (sessionId) {
    sdkOptions.resume = sessionId;
  }

  return sdkOptions;
}

/**
 * Adds a session to the active sessions map
 * @param {string} sessionId - Session identifier
 * @param {Object} queryInstance - SDK query instance
 * @param {Array<string>} tempImagePaths - Temp image file paths for cleanup
 * @param {string} tempDir - Temp directory for cleanup
 * @param {string} projectPath - Project path for the session
 * @param {string} lastUserInput - The user's command/input for this session
 * @param {Object} permissionPolicy - The permission policy for this session
 */
function addSession(sessionId, queryInstance, tempImagePaths = [], tempDir = null, projectPath = null, lastUserInput = null, permissionPolicy = null) {
  console.log(`[addSession] Storing session ${sessionId} with permissionPolicy:`, JSON.stringify(permissionPolicy));
  activeSessions.set(sessionId, {
    instance: queryInstance,
    startTime: Date.now(),
    status: 'running',
    tempImagePaths,
    tempDir,
    projectPath,
    lastUserInput,
    permissionPolicy
  });
}

/**
 * Updates the status of an active session
 * @param {string} sessionId - Session identifier
 * @param {string} status - New status ('running', 'waiting_input', 'completed', 'failed')
 * @param {string} lastUserInput - Optional: update the last user input
 */
function updateSessionStatus(sessionId, status, lastUserInput = null) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.status = status;
    if (lastUserInput !== null) {
      session.lastUserInput = lastUserInput;
    }
  }
}

/**
 * Removes a session from the active sessions map
 * @param {string} sessionId - Session identifier
 */
function removeSession(sessionId) {
  console.log(`[removeSession] Removing session ${sessionId}`);
  activeSessions.delete(sessionId);
}

/**
 * Updates session status and schedules delayed removal
 * This allows the frontend to see the final status (completed/failed) before cleanup
 * @param {string} sessionId - Session identifier
 * @param {string} finalStatus - Final status ('completed' or 'failed')
 * @param {number} delayMs - Delay before removal in milliseconds (default: 0 = don't auto-remove)
 * @param {string} summary - Optional summary of what the session accomplished
 */
function scheduleSessionRemoval(sessionId, finalStatus, delayMs = 0, summary = null) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.status = finalStatus;
    session.completedAt = Date.now();
    if (summary) {
      session.summary = summary;
    }
    // If delayMs > 0, auto-remove after delay; otherwise wait for manual acknowledgment
    if (delayMs > 0) {
      setTimeout(() => {
        // Only remove if status hasn't changed (e.g., session wasn't resumed)
        const currentSession = activeSessions.get(sessionId);
        if (currentSession && currentSession.status === finalStatus) {
          removeSession(sessionId);
        }
      }, delayMs);
    }
  }
}

/**
 * Acknowledges a completed/failed session and removes it from active sessions
 * Called when user views the session after completion
 * @param {string} sessionId - Session identifier
 * @returns {boolean} True if session was acknowledged and removed
 */
function acknowledgeSessionCompletion(sessionId) {
  const session = activeSessions.get(sessionId);
  if (session && (session.status === 'completed' || session.status === 'failed')) {
    removeSession(sessionId);
    return true;
  }
  return false;
}

/**
 * Gets a session from the active sessions map
 * @param {string} sessionId - Session identifier
 * @returns {Object|undefined} Session data or undefined
 */
function getSession(sessionId) {
  return activeSessions.get(sessionId);
}

/**
 * Sets a summary for a session (used when session completes)
 * @param {string} sessionId - Session identifier
 * @param {string} summary - Summary of what the session accomplished
 * @returns {boolean} True if session was found and updated
 */
function setSessionSummary(sessionId, summary) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.summary = summary;
    return true;
  }
  return false;
}

/**
 * Gets the permissionPolicy for a session
 * @param {string} sessionId - Session identifier
 * @returns {Object|null} Permission policy or null if not found
 */
function getSessionPermissionPolicy(sessionId) {
  const session = activeSessions.get(sessionId);
  console.log(`[getSessionPermissionPolicy] Session ${sessionId}:`, session ? JSON.stringify(session.permissionPolicy) : 'NOT FOUND');
  return session?.permissionPolicy || null;
}

/**
 * Gets all active session IDs
 * @returns {Array<string>} Array of active session IDs
 */
function getAllSessions() {
  return Array.from(activeSessions.keys());
}

/**
 * Transforms SDK messages to WebSocket format expected by frontend
 * @param {Object} sdkMessage - SDK message object
 * @returns {Object} Transformed message ready for WebSocket
 */
function transformMessage(sdkMessage) {
  // SDK messages are already in a format compatible with the frontend
  // The CLI sends them wrapped in {type: 'claude-response', data: message}
  // We'll do the same here to maintain compatibility
  return sdkMessage;
}

/**
 * Extracts token usage from SDK result messages
 * @param {Object} resultMessage - SDK result message
 * @returns {Object|null} Token budget object or null
 */
function extractTokenBudget(resultMessage) {
  if (resultMessage.type !== 'result' || !resultMessage.modelUsage) {
    return null;
  }

  // Get the first model's usage data
  const modelKey = Object.keys(resultMessage.modelUsage)[0];
  const modelData = resultMessage.modelUsage[modelKey];

  if (!modelData) {
    return null;
  }

  // Use cumulative tokens if available (tracks total for the session)
  // Otherwise fall back to per-request tokens
  const inputTokens = modelData.cumulativeInputTokens || modelData.inputTokens || 0;
  const outputTokens = modelData.cumulativeOutputTokens || modelData.outputTokens || 0;
  const cacheReadTokens = modelData.cumulativeCacheReadInputTokens || modelData.cacheReadInputTokens || 0;
  const cacheCreationTokens = modelData.cumulativeCacheCreationInputTokens || modelData.cacheCreationInputTokens || 0;

  // Total used = input + output + cache tokens
  const totalUsed = inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens;

  // Use configured context window budget from environment (default 160000)
  // This is the user's budget limit, not the model's context window
  const contextWindow = parseInt(process.env.CONTEXT_WINDOW) || 160000;

  console.log(`Token calculation: input=${inputTokens}, output=${outputTokens}, cache=${cacheReadTokens + cacheCreationTokens}, total=${totalUsed}/${contextWindow}`);

  return {
    used: totalUsed,
    total: contextWindow
  };
}

/**
 * Handles image processing for SDK queries
 * Saves images to persistent storage for history AND returns base64 content blocks for SDK
 * Images are stored in {serverCwd}/.claude-code-ui/projects/{hash}/images/{sessionId}/ for history
 * @param {string} command - Original user prompt
 * @param {Array} images - Array of image objects with base64 data
 * @param {string} cwd - Working directory (project path) for determining storage location
 * @param {string} sessionId - Session ID for organizing images (optional)
 * @returns {Promise<Object>} {modifiedCommand, imagePaths, imageDir, imageContentBlocks}
 */
async function handleImages(command, images, cwd, sessionId = null) {
  const imagePaths = [];
  const imageContentBlocks = []; // Base64 content blocks for SDK
  let imageDir = null;

  if (!images || images.length === 0) {
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  }

  try {
    // Create PERSISTENT directory for images in centralized storage
    // This ensures images survive session restarts and can be loaded from history
    // without polluting the user's project directory
    const projectPath = cwd || process.cwd();
    const timestamp = Date.now().toString();
    const sessionFolder = sessionId || timestamp;
    imageDir = getProjectStoragePath(projectPath, path.join('images', sessionFolder, timestamp));
    await fs.mkdir(imageDir, { recursive: true });

    // Process each image
    for (const [index, image] of images.entries()) {
      // Extract base64 data and mime type
      const matches = image.data.match(/^data:([^;]+);base64,(.+)$/);
      if (!matches) {
        console.error('Invalid image data format');
        continue;
      }

      const [, mimeType, base64Data] = matches;
      const extension = mimeType.split('/')[1] || 'png';
      const filename = `image_${index}.${extension}`;
      const filepath = path.join(imageDir, filename);

      // Write base64 data to file for persistent storage (history display)
      await fs.writeFile(filepath, Buffer.from(base64Data, 'base64'));
      imagePaths.push(filepath);

      // Create base64 content block for SDK (no file path needed)
      imageContentBlocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: mimeType,
          data: base64Data
        }
      });
    }

    // Command stays as-is, images are passed separately via content blocks
    console.log(`Processed ${imagePaths.length} images: stored to ${imageDir}, passing ${imageContentBlocks.length} base64 blocks to SDK`);
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  } catch (error) {
    console.error('Error processing images for SDK:', error);
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  }
}

/**
 * Legacy cleanup function - NO LONGER DELETES FILES
 * Images are now stored persistently in centralized storage
 * This function is kept for backwards compatibility but is now a no-op
 * @param {Array<string>} imagePaths - Array of image file paths (not deleted)
 * @param {string} imageDir - Image directory path (not deleted)
 */
async function cleanupTempFiles(imagePaths, imageDir) {
  // NO-OP: Images are now persistent and should NOT be deleted
  // They are stored in centralized storage for later retrieval from session history
  if (imagePaths && imagePaths.length > 0) {
    console.log(`[Image Storage] Keeping ${imagePaths.length} persistent images in: ${imageDir}`);
  }
}

/**
 * Gets the claude-code-ui MCP server configuration for auto-injection
 * This enables all sessions to have report_to_master capability
 * @returns {Object|null} MCP server config or null if not available
 */
async function getClaudeCodeUIMcpConfig() {
  try {
    // Get the project root (where this server is running from)
    const projectRoot = process.cwd();
    const mcpServerPath = path.join(projectRoot, 'mcp-server', 'server.py');
    const venvPythonPath = path.join(projectRoot, 'mcp-server', '.venv', 'bin', 'python');

    // Check if MCP server exists
    try {
      await fs.access(mcpServerPath);
      await fs.access(venvPythonPath);
    } catch {
      console.log('[MCP Auto-inject] claude-code-ui MCP server not found, skipping auto-injection');
      return null;
    }

    // Get the backend URL from environment or .dev-server.json
    let backendUrl = process.env.CLAUDE_CODE_UI_URL;

    if (!backendUrl) {
      // Try to read from .dev-server.json
      const devServerPath = path.join(projectRoot, '.dev-server.json');
      try {
        const devServerContent = await fs.readFile(devServerPath, 'utf8');
        const devServerConfig = JSON.parse(devServerContent);
        if (devServerConfig.server && devServerConfig.server.port) {
          backendUrl = `http://localhost:${devServerConfig.server.port}`;
        }
      } catch {
        // Default to common port
        backendUrl = 'http://localhost:3001';
      }
    }

    console.log(`[MCP Auto-inject] claude-code-ui MCP: ${mcpServerPath}, backend: ${backendUrl}`);

    return {
      command: venvPythonPath,
      args: [mcpServerPath],
      env: {
        CLAUDE_CODE_UI_URL: backendUrl
      }
    };
  } catch (error) {
    console.error('[MCP Auto-inject] Error getting claude-code-ui MCP config:', error.message);
    return null;
  }
}

/**
 * Loads MCP server configurations from multiple sources:
 * 1. Auto-injected claude-code-ui MCP (for cross-session coordination)
 * 2. ~/.claude.json global config
 * 3. ~/.claude.json project-specific config
 * 4. Project-level .mcp.json (highest priority)
 * @param {string} cwd - Current working directory for project-specific configs
 * @returns {Object|null} MCP servers object or null if none found
 */
async function loadMcpConfig(cwd) {
  try {
    let mcpServers = {};

    // 0. Auto-inject claude-code-ui MCP for cross-session coordination
    // This gives all sessions the report_to_master tool without manual config
    const claudeCodeUiMcp = await getClaudeCodeUIMcpConfig();
    if (claudeCodeUiMcp) {
      mcpServers['claude-code-ui'] = claudeCodeUiMcp;
      console.log('[MCP Auto-inject] Added claude-code-ui MCP for cross-session coordination');
    }

    // 1. Load from ~/.claude.json (global and project-specific)
    const claudeConfigPath = path.join(os.homedir(), '.claude.json');
    try {
      await fs.access(claudeConfigPath);
      const configContent = await fs.readFile(claudeConfigPath, 'utf8');
      const claudeConfig = JSON.parse(configContent);

      // Add global MCP servers
      if (claudeConfig.mcpServers && typeof claudeConfig.mcpServers === 'object') {
        mcpServers = { ...mcpServers, ...claudeConfig.mcpServers };
        console.log(`Loaded ${Object.keys(claudeConfig.mcpServers).length} global MCP servers from ~/.claude.json`);
      }

      // Add project-specific from claudeProjects
      if (claudeConfig.claudeProjects && cwd) {
        const projectConfig = claudeConfig.claudeProjects[cwd];
        if (projectConfig && projectConfig.mcpServers && typeof projectConfig.mcpServers === 'object') {
          mcpServers = { ...mcpServers, ...projectConfig.mcpServers };
          console.log(`Loaded ${Object.keys(projectConfig.mcpServers).length} project-specific MCP servers from ~/.claude.json`);
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('Failed to parse ~/.claude.json:', error.message);
      }
    }

    // 2. Load from project-level .mcp.json (highest priority - overrides global)
    if (cwd) {
      const projectMcpPath = path.join(cwd, '.mcp.json');
      try {
        await fs.access(projectMcpPath);
        const projectMcpContent = await fs.readFile(projectMcpPath, 'utf8');
        const projectMcpConfig = JSON.parse(projectMcpContent);

        if (projectMcpConfig.mcpServers && typeof projectMcpConfig.mcpServers === 'object') {
          mcpServers = { ...mcpServers, ...projectMcpConfig.mcpServers };
          console.log(`Loaded ${Object.keys(projectMcpConfig.mcpServers).length} MCP servers from ${projectMcpPath}`);
        }
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.error(`Failed to parse ${projectMcpPath}:`, error.message);
        }
      }
    }

    // Return null if no servers found
    if (Object.keys(mcpServers).length === 0) {
      console.log('No MCP servers configured');
      return null;
    }

    console.log(`Total MCP servers loaded: ${Object.keys(mcpServers).length} - ${Object.keys(mcpServers).join(', ')}`);
    return mcpServers;
  } catch (error) {
    console.error('Error loading MCP config:', error.message);
    return null;
  }
}

/**
 * Executes a Claude query using the SDK
 * @param {string} command - User prompt/command
 * @param {Object} options - Query options
 * @param {Object} ws - WebSocket connection
 * @returns {Promise<void>}
 */
async function queryClaudeSDK(command, options = {}, ws) {
  const { sessionId } = options;
  let capturedSessionId = sessionId;
  let sessionCreatedSent = false;
  let tempImagePaths = [];
  let tempDir = null;
  let browserMCP = false;
  let persistentWrapper = null;

  try {
    // Map CLI options to SDK format
    const sdkOptions = mapCliOptionsToSDK(options);

    // AI Master session detection and auto-allow orchestration tools
    // This allows AI Master to use MCP tools without UI approval, solving the
    // circular dependency where AI Master needs to approve child session permissions
    // but its own MCP tool calls would also need approval.
    const isAIMasterSession = options.cwd?.includes('.claude-code-ui/ai-master');
    if (isAIMasterSession) {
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
      ];

      sdkOptions.allowedTools = [
        ...(sdkOptions.allowedTools || []),
        ...AI_MASTER_ORCHESTRATION_TOOLS
      ];

      console.log('[AI Master] Auto-allowing orchestration tools for AI Master session');
    }

    // Load MCP configuration
    const mcpServers = await loadMcpConfig(options.cwd);
    if (mcpServers) {
      sdkOptions.mcpServers = mcpServers;
    }

    // Handle images - save to persistent files and create base64 content blocks
    const imageResult = await handleImages(command, options.images, options.cwd, options.sessionId);
    const finalCommand = imageResult.modifiedCommand;
    const imageContentBlocks = imageResult.imageContentBlocks || [];
    // Note: We no longer store these for cleanup since images are now persistent
    // Keep variables for backwards compatibility with session tracking
    tempImagePaths = imageResult.imagePaths;
    tempDir = imageResult.imageDir;

    // Gate tool usage with explicit UI approval when not auto-approved.
    // This does not render UI or persist permissions; it only bridges to the UI
    // via WebSocket and waits for the response, introduced so tool calls pause
    // instead of auto-running when the allowlist is empty.
    sdkOptions.canUseTool = async (toolName, input, context) => {
      // Debug log to track permission mode
      console.log(`[canUseTool] Tool: ${toolName}, permissionMode: ${sdkOptions.permissionMode}`);

      if (sdkOptions.permissionMode === 'bypassPermissions') {
        console.log(`[canUseTool] BYPASS: ${toolName} - bypassPermissions mode active`);
        return { behavior: 'allow', updatedInput: input };
      }

      const isDisallowed = (sdkOptions.disallowedTools || []).some(entry =>
        matchesToolPermission(entry, toolName, input)
      );
      if (isDisallowed) {
        return { behavior: 'deny', message: 'Tool disallowed by settings' };
      }

      const isAllowed = (sdkOptions.allowedTools || []).some(entry =>
        matchesToolPermission(entry, toolName, input)
      );
      if (isAllowed) {
        return { behavior: 'allow', updatedInput: input };
      }

      // Auto-evaluate using permission policy (for AI Master sessions)
      // This allows safe read-only operations without user intervention
      const permissionPolicy = options.permissionPolicy || { mode: 'manual' };
      if (permissionPolicy.mode && permissionPolicy.mode !== 'manual') {
        const evalResult = permissionEvaluator.evaluate(toolName, input, permissionPolicy);

        // Use ws.getSessionId() if available for dynamic session ID lookup
        const evalSessionId = (ws.getSessionId && typeof ws.getSessionId === 'function')
          ? ws.getSessionId()
          : (capturedSessionId || sessionId || null);

        if (evalResult.decision === 'allow') {
          console.log(`[PermissionEval] ALLOW: ${toolName} - ${evalResult.reason}`);
          ws.send({
            type: 'claude-permission-auto-allowed',
            toolName,
            reason: evalResult.reason,
            sessionId: evalSessionId
          });
          return { behavior: 'allow', updatedInput: input };
        }

        if (evalResult.decision === 'deny') {
          console.log(`[PermissionEval] DENY: ${toolName} - ${evalResult.reason}`);
          ws.send({
            type: 'claude-permission-auto-denied',
            toolName,
            reason: evalResult.reason,
            sessionId: evalSessionId
          });
          return { behavior: 'deny', message: evalResult.reason };
        }

        // decision === 'ask_user' falls through to the user approval flow below
        console.log(`[PermissionEval] ASK_USER: ${toolName} - ${evalResult.reason}`);
      }

      const requestId = createRequestId();

      // Use ws.getSessionId() if available for dynamic session ID lookup
      // This handles persistent Query reuse where the closure's capturedSessionId may be stale
      const currentSessionId = (ws.getSessionId && typeof ws.getSessionId === 'function')
        ? ws.getSessionId()
        : (capturedSessionId || sessionId || null);

      console.log('[DEBUG] Tool permission request:', {
        requestId,
        toolName,
        sessionId: currentSessionId,
        input: JSON.stringify(input).slice(0, 200)
      });

      // Update session status to waiting_input
      if (currentSessionId) {
        updateSessionStatus(currentSessionId, 'waiting_input');
      }

      // Ensure toolName is valid and not empty
      const safeToolName = toolName && typeof toolName === 'string' && toolName.trim()
        ? toolName.trim()
        : 'UnknownTool';

      console.log(`[PERMISSION] Requesting permission for tool: "${safeToolName}" (original: "${toolName}")`);

      // Check if file-based permission hook is enabled (for AI Master managed sessions)
      if (options.enablePermissionHook) {
        console.log(`[PERMISSION] Using file-based permission hook for: ${safeToolName}`);

        const fileRequestId = generateFileRequestId(currentSessionId, requestId);

        // Notify UI that a permission is pending (for monitoring)
        ws.send({
          type: 'claude-permission-request',
          requestId: fileRequestId,
          toolName: safeToolName,
          input,
          sessionId: currentSessionId,
          fileBasedHook: true
        });

        // Wait for file-based decision from AI Master
        const fileDecision = await waitForFileBasedApproval(
          fileRequestId,
          currentSessionId,
          safeToolName,
          input,
          options.cwd,
          {
            signal: context?.signal,
            onCancel: (reason) => {
              ws.send({
                type: 'claude-permission-cancelled',
                requestId: fileRequestId,
                reason,
                sessionId: currentSessionId
              });
            }
          }
        );

        // Restore session status
        if (currentSessionId) {
          updateSessionStatus(currentSessionId, 'running');
        }

        if (!fileDecision) {
          // Timeout - fall back to normal permission flow
          console.log(`[PERMISSION] File-based hook timeout, falling back to UI flow`);

          // Cancel the file-based request so UI can remove it from pending list
          ws.send({
            type: 'claude-permission-cancelled',
            requestId: fileRequestId,
            reason: 'timeout_fallback_to_ui',
            sessionId: currentSessionId
          });

          // Send a notification to help users understand what happened
          ws.send({
            type: 'claude-permission-timeout-fallback',
            originalRequestId: fileRequestId,
            toolName: safeToolName,
            sessionId: currentSessionId,
            message: 'AI Master did not respond in time. Please approve manually.'
          });
        } else if (fileDecision.cancelled) {
          return { behavior: 'deny', message: 'Permission request cancelled' };
        } else if (fileDecision.allow) {
          return { behavior: 'allow', updatedInput: fileDecision.updatedInput ?? input };
        } else {
          return { behavior: 'deny', message: fileDecision.message ?? 'AI Master denied tool use' };
        }

        // Fall through to UI-based approval if file hook times out
      }

      ws.send({
        type: 'claude-permission-request',
        requestId,
        toolName: safeToolName,
        input,
        sessionId: currentSessionId
      });

      // Wait for the UI; if the SDK cancels, notify the UI so it can dismiss the banner.
      // This does not retry or resurface the prompt; it just reflects the cancellation.
      const decision = await waitForToolApproval(requestId, {
        signal: context?.signal,
        onCancel: (reason) => {
          ws.send({
            type: 'claude-permission-cancelled',
            requestId,
            reason,
            sessionId: currentSessionId
          });
        }
      });

      // Restore session status to running after getting response
      if (currentSessionId) {
        updateSessionStatus(currentSessionId, 'running');
      }

      if (!decision) {
        return { behavior: 'deny', message: 'Permission request timed out' };
      }

      if (decision.cancelled) {
        return { behavior: 'deny', message: 'Permission request cancelled' };
      }

      if (decision.allow) {
        // rememberEntry only updates this run's in-memory allowlist to prevent
        // repeated prompts in the same session; persistence is handled by the UI.
        if (decision.rememberEntry && typeof decision.rememberEntry === 'string') {
          if (!sdkOptions.allowedTools.includes(decision.rememberEntry)) {
            sdkOptions.allowedTools.push(decision.rememberEntry);
          }
          if (Array.isArray(sdkOptions.disallowedTools)) {
            sdkOptions.disallowedTools = sdkOptions.disallowedTools.filter(entry => entry !== decision.rememberEntry);
          }
        }
        return { behavior: 'allow', updatedInput: decision.updatedInput ?? input };
      }

      return { behavior: 'deny', message: decision.message ?? 'User denied tool use' };
    };

    // Check if we should use persistent Query for browser MCPs
    browserMCP = hasBrowserMCP(mcpServers);
    let queryInstance;
    let input = null;
    let tempSessionKey = null; // For new sessions without sessionId yet

    if (browserMCP) {
      // For browser MCPs, use Pushable-based persistent Query
      // Use sessionId if available, otherwise use cwd as temporary key
      const sessionKey = sessionId
        ? `${options.cwd || 'global'}-${sessionId}`
        : `${options.cwd || 'global'}-new-${Date.now()}`;

      if (!sessionId) {
        tempSessionKey = sessionKey; // Track for later remapping
        console.log(`🆕 Creating persistent Query for NEW browser MCP session: ${sessionKey}`);
      }

      persistentWrapper = sessionId ? getPersistentQuery(sessionKey) : null;

      if (persistentWrapper && persistentWrapper.isActive) {
        // Reuse existing Query instance - push new message to input stream
        console.log(`♻️ Reusing persistent Query for browser MCP session: ${sessionKey}`);
        queryInstance = persistentWrapper.query;
        input = persistentWrapper.input;
        persistentWrapper.lastUsed = Date.now();
        resetQueryTimeout(sessionKey);

        // Update ws.sessionId so canUseTool can get the correct session ID
        if (ws.setSessionId && typeof ws.setSessionId === 'function') {
          ws.setSessionId(sessionId);
        }

        // Push the new message to the existing input stream (must be SDKUserMessage format)
        // Note: For subsequent messages, imageContentBlocks will be empty since images are only in first message
        const sdkMessage = textToSDKUserMessage(finalCommand, sessionId, imageContentBlocks);
        input.push(sdkMessage);
        console.log(`📤 Pushed new SDKUserMessage to persistent Query input stream`);
      } else {
        // Create new persistent Query with Pushable input
        console.log(`🆕 Creating new persistent Query for browser MCP session: ${sessionKey}`);
        input = new Pushable();

        // Push the first message in SDKUserMessage format
        // Note: For new sessions, sessionId might be null - it will be updated when we get the real session_id
        const sdkMessage = textToSDKUserMessage(finalCommand, sessionId || 'pending', imageContentBlocks);
        input.push(sdkMessage);

        queryInstance = query({
          prompt: input, // Use Pushable as input stream (AsyncIterable<SDKUserMessage>)
          options: sdkOptions
        });

        // Store as persistent Query
        persistentWrapper = createPersistentQuery(sessionKey, queryInstance, input, sdkOptions);
      }
    } else {
      // Regular non-persistent Query for non-browser MCPs
      console.log('🔍 Creating regular query instance (non-browser MCP)');

      // If we have images, we need to use a message format instead of simple string
      // The SDK query function accepts either a string or an async generator of messages
      if (imageContentBlocks.length > 0) {
        // Build content array with images and text
        const content = [...imageContentBlocks];
        if (finalCommand) {
          content.push({ type: 'text', text: finalCommand });
        }

        // Create an async generator that yields the message with images
        async function* messageGenerator() {
          yield {
            type: 'user',
            message: {
              role: 'user',
              content: content
            }
          };
        }

        queryInstance = query({
          prompt: messageGenerator(),
          options: sdkOptions
        });
      } else {
        queryInstance = query({
          prompt: finalCommand,
          options: sdkOptions
        });
      }
    }

    // Track the query instance for abort capability
    if (capturedSessionId) {
      addSession(capturedSessionId, queryInstance, tempImagePaths, tempDir, options.cwd, finalCommand || command, options.permissionPolicy);
    }

    // Process streaming messages
    console.log('Starting async generator loop for session:', capturedSessionId || 'NEW');
    console.log(`📌 Is browser MCP: ${browserMCP}, Is persistent: ${!!persistentWrapper}`);

    // Message processing loop
    // For persistent queries, we use manual iteration to avoid auto-cleanup
    // For regular queries, we use for-await for simplicity
    let loopCompleted = false;

    if (persistentWrapper) {
      // Manual iteration for persistent queries
      console.log('🔄 Using manual iteration for persistent Query');

      while (true) {
        const { value: message, done } = await queryInstance.next();

        if (done || !message) {
          console.log('📍 Query iteration done or no message');
          loopCompleted = true;
          break;
        }

        // Capture session ID from first message
        if (message.session_id && !capturedSessionId) {
          capturedSessionId = message.session_id;
          addSession(capturedSessionId, queryInstance, tempImagePaths, tempDir, options.cwd, finalCommand || command, options.permissionPolicy);

          if (ws.setSessionId && typeof ws.setSessionId === 'function') {
            ws.setSessionId(capturedSessionId);
          }

          if (!sessionId && !sessionCreatedSent) {
            sessionCreatedSent = true;
            ws.send({
              type: 'session-created',
              sessionId: capturedSessionId
            });

            // Remap persistent Query from temporary key to real sessionId
            if (tempSessionKey && persistentWrapper) {
              const realSessionKey = `${options.cwd || 'global'}-${capturedSessionId}`;
              console.log(`🔄 Remapping persistent Query from ${tempSessionKey} to ${realSessionKey}`);
              persistentQueries.delete(tempSessionKey);
              persistentQueries.set(realSessionKey, persistentWrapper);

              // Update timeout
              if (queryTimeouts.has(tempSessionKey)) {
                clearTimeout(queryTimeouts.get(tempSessionKey));
                queryTimeouts.delete(tempSessionKey);
              }
              resetQueryTimeout(realSessionKey);
              tempSessionKey = null;
            }
          }
        }

        // Transform and send message to WebSocket
        const transformedMessage = transformMessage(message);
        ws.send({
          type: 'claude-response',
          data: transformedMessage,
          sessionId: capturedSessionId || sessionId || null
        });

        // Extract and send token budget updates from result messages
        if (message.type === 'result') {
          const tokenBudget = extractTokenBudget(message);
          if (tokenBudget) {
            console.log('Token budget from modelUsage:', tokenBudget);
            ws.send({
              type: 'token-budget',
              data: tokenBudget,
              sessionId: capturedSessionId || sessionId || null
            });
          }

          // For persistent queries, result means this turn is complete
          // but we keep the Query alive for next messages
          console.log('📍 Result received - turn complete, keeping Query alive');
          loopCompleted = true;
          break;
        }
      }
    } else {
      // Standard for-await loop for regular queries
      for await (const message of queryInstance) {
        // Capture session ID from first message
        if (message.session_id && !capturedSessionId) {
          capturedSessionId = message.session_id;
          addSession(capturedSessionId, queryInstance, tempImagePaths, tempDir, options.cwd, finalCommand || command, options.permissionPolicy);

          if (ws.setSessionId && typeof ws.setSessionId === 'function') {
            ws.setSessionId(capturedSessionId);
          }

          if (!sessionId && !sessionCreatedSent) {
            sessionCreatedSent = true;
            ws.send({
              type: 'session-created',
              sessionId: capturedSessionId
            });
          }
        }

        // Transform and send message to WebSocket
        const transformedMessage = transformMessage(message);
        ws.send({
          type: 'claude-response',
          data: transformedMessage,
          sessionId: capturedSessionId || sessionId || null
        });

        // Extract and send token budget updates from result messages
        if (message.type === 'result') {
          const tokenBudget = extractTokenBudget(message);
          if (tokenBudget) {
            console.log('Token budget from modelUsage:', tokenBudget);
            ws.send({
              type: 'token-budget',
              data: tokenBudget,
              sessionId: capturedSessionId || sessionId || null
            });
          }
        }
      }
      loopCompleted = true;
    }

    // Handle completion differently for persistent vs regular queries
    if (persistentWrapper) {
      // For persistent queries, don't cleanup - just reset timeout
      console.log(`🔒 Keeping persistent Query alive for browser MCP`);
      const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
      resetQueryTimeout(sessionKey);

      // Mark session as completed but don't remove
      if (capturedSessionId) {
        updateSessionStatus(capturedSessionId, 'completed');
      }
    } else {
      // Mark session as completed and schedule delayed cleanup
      // This allows frontend to see 'completed' status before removal
      if (capturedSessionId) {
        scheduleSessionRemoval(capturedSessionId, 'completed');
      }
    }

    // Clean up temporary image files
    await cleanupTempFiles(tempImagePaths, tempDir);

    // Send completion event
    console.log('Streaming complete, sending claude-complete event');
    ws.send({
      type: 'claude-complete',
      sessionId: capturedSessionId,
      exitCode: 0,
      isNewSession: !sessionId && !!command
    });
    console.log('claude-complete event sent');

  } catch (error) {
    console.error('SDK query error:', error);

    // Handle cleanup differently for persistent vs regular queries
    if (persistentWrapper && browserMCP) {
      // For persistent queries, keep them alive even after error
      console.log(`🔒 Error occurred, but keeping persistent Query alive for browser MCP`);
      const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
      resetQueryTimeout(sessionKey);

      // Mark session as failed but don't remove
      if (capturedSessionId) {
        updateSessionStatus(capturedSessionId, 'failed');
      }
    } else {
      // Mark session as failed and schedule delayed cleanup
      // This allows frontend to see 'failed' status before removal
      if (capturedSessionId) {
        scheduleSessionRemoval(capturedSessionId, 'failed');
      }
    }

    // Clean up temporary image files on error
    await cleanupTempFiles(tempImagePaths, tempDir);

    // Send error to WebSocket
    ws.send({
      type: 'claude-error',
      error: error.message,
      sessionId: capturedSessionId || sessionId || null
    });

    throw error;
  }
}

/**
 * Aborts an active SDK session
 * @param {string} sessionId - Session identifier
 * @returns {boolean} True if session was aborted, false if not found
 */
async function abortClaudeSDKSession(sessionId) {
  const session = getSession(sessionId);

  if (!session) {
    console.log(`Session ${sessionId} not found`);
    return false;
  }

  // Check if the session is already completed or failed - no need to abort
  if (session.status === 'completed' || session.status === 'failed') {
    console.log(`Session ${sessionId} already ${session.status}, skipping abort`);
    return true;
  }

  try {
    console.log(`Aborting SDK session: ${sessionId}`);

    // Check if the query instance and transport are still available for writing
    // The transport may have already closed if the underlying process exited
    const query = session.instance;
    const transport = query?.transport;

    // Check transport readiness before attempting interrupt
    // transport.ready is false if the transport was never started or has been closed
    // transport.child?.killed or exitCode !== null means the process has terminated
    const transportReady = transport?.ready &&
                          !transport?.child?.killed &&
                          transport?.child?.exitCode === null;

    if (!transportReady) {
      console.log(`Session ${sessionId} transport is no longer ready, cleaning up without interrupt`);
    } else {
      // Call interrupt() on the query instance
      try {
        await query.interrupt();
      } catch (interruptError) {
        // Handle specific transport errors gracefully
        // These occur when the process exits between our check and the interrupt call
        if (interruptError.message?.includes('ProcessTransport is not ready') ||
            interruptError.message?.includes('Cannot write to terminated process') ||
            interruptError.message?.includes('Operation aborted')) {
          console.log(`Session ${sessionId} transport closed during abort, continuing with cleanup`);
        } else {
          // Re-throw unexpected errors
          throw interruptError;
        }
      }
    }

    // Clean up temporary image files
    await cleanupTempFiles(session.tempImagePaths, session.tempDir);

    // Mark session as failed (aborted) and schedule delayed cleanup
    // This allows frontend to see the final status before removal
    scheduleSessionRemoval(sessionId, 'failed');

    return true;
  } catch (error) {
    console.error(`Error aborting session ${sessionId}:`, error);
    // Even on error, try to clean up the session state
    try {
      await cleanupTempFiles(session.tempImagePaths, session.tempDir);
      scheduleSessionRemoval(sessionId, 'failed');
    } catch (cleanupError) {
      console.error(`Error during cleanup of session ${sessionId}:`, cleanupError);
    }
    return false;
  }
}

/**
 * Checks if an SDK session is currently active
 * @param {string} sessionId - Session identifier
 * @returns {boolean} True if session is active
 */
function isClaudeSDKSessionActive(sessionId) {
  const session = getSession(sessionId);
  // Check for 'running' status (session is actively processing)
  // Also check 'waiting_input' for sessions waiting for permission approval
  return session && (session.status === 'running' || session.status === 'waiting_input');
}

/**
 * Gets all active SDK session IDs
 * @returns {Array<string>} Array of active session IDs
 */
function getActiveClaudeSDKSessions() {
  const sessions = [];
  for (const [sessionId, sessionData] of activeSessions) {
    sessions.push({
      sessionId,
      status: sessionData.status || 'active',
      startTime: sessionData.startTime,
      projectPath: sessionData.projectPath,
      lastUserInput: sessionData.lastUserInput || null
    });
  }
  return sessions;
}

/**
 * Closes all persistent Query instances
 * Call this during process shutdown to clean up browser MCP connections
 */
async function closeAllPersistentQueries() {
  console.log('🔚 Closing all persistent Query instances...');

  for (const key of persistentQueries.keys()) {
    await closePersistentQuery(key);
  }

  console.log('✅ All persistent Query instances closed');
}

/**
 * Gets statistics about persistent queries
 * @returns {Object} Stats about persistent queries
 */
function getPersistentQueryStats() {
  const stats = {
    activeQueries: persistentQueries.size,
    queries: []
  };

  for (const [key, wrapper] of persistentQueries.entries()) {
    stats.queries.push({
      key: key,
      isActive: wrapper.isActive,
      createdAt: wrapper.createdAt,
      lastUsed: wrapper.lastUsed,
      uptime: Date.now() - wrapper.createdAt,
      idleTime: Date.now() - wrapper.lastUsed
    });
  }

  return stats;
}

// Export public API
export {
  queryClaudeSDK,
  abortClaudeSDKSession,
  isClaudeSDKSessionActive,
  getActiveClaudeSDKSessions,
  closeAllPersistentQueries,
  getPersistentQueryStats,
  resolveToolApproval,
  acknowledgeSessionCompletion,
  setSessionSummary,
  getSessionPermissionPolicy
};
