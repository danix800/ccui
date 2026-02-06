/**
 * Core SDK query functionality - the main queryClaudeSDK function and mapCliOptionsToSDK
 */

import { query } from '@anthropic-ai/claude-agent-sdk';
import { CLAUDE_MODELS } from '../../shared/modelConstants.js';
import { evaluator as permissionEvaluator } from '../permission-evaluator.js';

// Import from our modular components
import { Pushable, createRequestId } from './utilities.js';
import {
  addSession,
  updateSessionStatus,
  scheduleSessionRemoval,
  getSession
} from './session-management.js';
import {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout
} from './persistent-queries.js';
import {
  waitForToolApproval,
  generateFileRequestId,
  waitForFileBasedApproval,
  matchesToolPermission
} from './permission-approval.js';
import {
  textToSDKUserMessage,
  transformMessage,
  extractTokenBudget
} from './message-handling.js';
import { loadMcpConfig, hasBrowserMCP } from './mcp-config.js';
import { handleImages, cleanupTempFiles } from './image-handling.js';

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

      console.log(`[DEBUG] Tool permission request: toolName=${toolName}, sessionId=${currentSessionId}, input=${JSON.stringify(input).slice(0, 100)}`);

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
              // Note: These would need to be imported from persistent-queries.js in real implementation
              // For now, we'll keep it simple since this is the main refactoring goal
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

export {
  mapCliOptionsToSDK,
  queryClaudeSDK,
  abortClaudeSDKSession
};