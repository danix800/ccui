/**
 * Core SDK query functionality - the main queryClaudeSDK function and mapCliOptionsToSDK
 * This module orchestrates the other modules for Claude SDK integration
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { handleImages, cleanupTempFiles } from '@server/claude-sdk/image-handling';
import { loadMcpConfig } from '@server/claude-sdk/mcp-config';
import {
  processMessage,
  runPersistentMessageLoop,
  handleQueryCompletion,
  handleQueryError,
  cleanupQueryTiming,
} from '@server/claude-sdk/message-loop';
import { closePersistentQuery } from '@server/claude-sdk/persistent-queries';
import {
  addSession,
  getSession,
  markSessionAborted,
  removeSession,
  updateSessionStatus,
  type QueryInstance,
} from '@server/claude-sdk/session-management';
import {
  createPersistentQuerySession,
  createSlashCommandQuery,
  sendCompletionEvent,
  sendErrorEvent,
} from '@server/claude-sdk/stream-handler';
import {
  isAIMasterSession,
  getAIMasterOrchestrationTools,
  createCanUseToolCallback,
} from '@server/claude-sdk/tool-executor';
import appSessionRepository from '@server/repositories/app-session';
import knowledgeRepo from '@server/repositories/knowledge';
import {
  getLatestLeafUuid,
  getCompactBoundaryTime,
  validateResumeUuid,
} from '@server/services/session-entry-cache';
import { emitSessionAborted } from '@server/services/session-events';
import { getInjectionConfig } from '@server/utils/knowledge-config';
import { buildKnowledgeBlock } from '@server/utils/knowledge-injection';
import { createLogger } from '@server/utils/logger';
import { CLAUDE_MODELS } from '@shared/modelConstants';

const log = createLogger(import.meta.url);

import type { ImageData } from '@server/claude-sdk/image-handling';
import type { PersistentQueryWrapper } from '@server/claude-sdk/index';
import type { SDKUserMessage } from '@server/claude-sdk/message-handling';
import type { MessageLoopResult } from '@server/claude-sdk/message-loop';
import type { Pushable } from '@server/claude-sdk/utilities';
import type { PermissionPolicy } from '@server/domain/session/permission-policy';
import type { WebSocket } from 'ws';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

// Type definitions
export interface ToolSettings {
  allowedTools?: string[];
  disallowedTools?: string[];
  skipPermissions?: boolean;
}

export type { PermissionPolicy } from '@server/domain/session/permission-policy';

export interface ClaudeOptions {
  sessionId?: string;
  appSessionId?: string;
  clientMessageId?: string;
  cwd?: string;
  toolsSettings?: ToolSettings;
  permissionMode?: string;
  permissionPolicy?: PermissionPolicy | null;
  images?: unknown[];
  model?: string;
  resumeSessionAt?: string;
  senderType?: string;
  senderIdentity?: { role: string; sessionId: string; projectPath: string };
  userPreferences?: {
    theme?: string;
    language?: string;
  };
}

export interface SDKOptions {
  cwd?: string;
  permissionMode?: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  model?: string;
  systemPrompt?: {
    type: string;
    preset: string;
    append?: string;
  };
  settingSources?: string[];
  resume?: string;
  resumeSessionAt?: string;
  mcpServers?: unknown;
  // canUseTool has a complex signature that doesn't match SDK's simpler type
  // We cast when passing to SDK
  canUseTool?: unknown;
  skipWebFetchPreflight?: boolean;
  enableFileCheckpointing?: boolean;
  thinking?: { type: 'enabled' | 'disabled' | 'adaptive' };
}

/**
 * Minimal writer interface for sending messages
 * This allows both WebSocket and custom writer objects to be used
 */
export interface MessageWriter {
  send: (data: unknown) => void;
  setSessionId?: (id: string) => void;
  getSessionId?: () => string | null;
}

/**
 * Reads user's ~/.claude/settings.json and extracts SDK Options-level fields
 * that are not part of the Settings interface (so not loaded via settingSources).
 * Results are cached after first read.
 */
let _cachedUserOptionsFromSettings: { skipWebFetchPreflight?: boolean } | null = null;
function getUserOptionsFromSettings(): { skipWebFetchPreflight?: boolean } {
  if (_cachedUserOptionsFromSettings !== null) return _cachedUserOptionsFromSettings;
  _cachedUserOptionsFromSettings = {};
  try {
    const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
    const content = fs.readFileSync(settingsPath, 'utf8');
    const settings = JSON.parse(content);
    if (typeof settings.skipWebFetchPreflight === 'boolean') {
      _cachedUserOptionsFromSettings.skipWebFetchPreflight = settings.skipWebFetchPreflight;
    }
  } catch {
    // File doesn't exist or is not valid JSON - use defaults
  }
  return _cachedUserOptionsFromSettings;
}

/**
 * Maps CLI options to SDK-compatible options format
 */
function mapCliOptionsToSDK(options: ClaudeOptions = {}): SDKOptions {
  const {
    sessionId,
    cwd,
    toolsSettings,
    permissionMode,
    permissionPolicy,
    images: _images,
  } = options;

  // Debug log to verify permissionPolicy is received
  log.debug(`mapCliOptionsToSDK received permissionPolicy: ${JSON.stringify(permissionPolicy)}`);

  const sdkOptions: SDKOptions = {};

  // Map working directory
  if (cwd) {
    sdkOptions.cwd = cwd;
  }

  // Map permission mode
  if (permissionMode && permissionMode !== 'default') {
    sdkOptions.permissionMode = permissionMode;
  }

  // Map tool settings
  const settings: ToolSettings = toolsSettings || {
    allowedTools: [],
    disallowedTools: [],
    skipPermissions: false,
  };

  // Handle tool permissions
  if (settings.skipPermissions && permissionMode !== 'plan') {
    // When skipping permissions, use bypassPermissions mode
    sdkOptions.permissionMode = 'bypassPermissions';
  }

  // Handle permissionPolicy.mode === 'bypass_all' from MCP new_session
  // This allows child sessions to bypass all permission checks when requested
  if (permissionPolicy?.mode === 'bypass_all') {
    sdkOptions.permissionMode = 'bypassPermissions';
    log.info('bypass_all mode enabled - all permissions will be auto-approved');
  }

  // Map allowed tools (always set to avoid implicit "allow all" defaults).
  // This does not grant permissions by itself; it just configures the SDK,
  // introduced because leaving it undefined made the SDK treat it as "all tools allowed."
  const allowedTools = [...(settings.allowedTools || [])];

  // Add plan mode default tools
  if (permissionMode === 'plan') {
    const planModeTools = [
      'Read',
      'Task',
      'exit_plan_mode',
      'TodoRead',
      'TodoWrite',
      'WebFetch',
      'WebSearch',
    ];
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

  // Map model - check environment variable first, then options, then default.
  // The SDK resolves short aliases (e.g. 'opus' → 'claude-opus-4-6') internally,
  // but we want to control which full model ID is used. Expand aliases here
  // so the SDK passes our chosen model ID verbatim to the CLI subprocess.
  const MODEL_ALIASES: Record<string, string> = {
    opus: 'claude-opus-4-7',
    opusplan: 'claude-opus-4-7',
  };
  const defaultModel = process.env.CLAUDE_DEFAULT_MODEL || CLAUDE_MODELS.DEFAULT;
  const rawModel = options.model || defaultModel;
  sdkOptions.model = MODEL_ALIASES[rawModel] ?? rawModel;
  log.info(`Using model: ${sdkOptions.model}`);

  // Explicitly set adaptive thinking for all models.
  // SDK 0.2.110 doesn't recognize newer models (e.g. claude-opus-4-7) and
  // falls back to thinking.type='enabled', which those models reject.
  sdkOptions.thinking = { type: 'adaptive' };

  // Map system prompt configuration
  // When appSessionId is available, inject session context so the session
  // knows its own IDs and can pass them to child sessions via new_session.
  const sessionContextParts: string[] = [];
  if (options.appSessionId) {
    sessionContextParts.push(`<app-session-id>${options.appSessionId}</app-session-id>`);
  }
  if (options.cwd) {
    sessionContextParts.push(`<project-path>${options.cwd}</project-path>`);
  }
  if (options.userPreferences) {
    const { theme, language } = options.userPreferences;
    if (theme) {
      sessionContextParts.push(`<theme>${theme}</theme>`);
    }
    if (language) {
      sessionContextParts.push(`<language>${language}</language>`);
    }
    log.info('Injecting user preferences into session context', { theme, language });
  }

  // Context-efficiency guidance — injected into every session to reduce Read-heavy patterns.
  // ~70 tokens; targets the biggest context consumer (Read = 48.7% of tool results).
  const contextEfficiencyGuidance = [
    '<context-efficiency>',
    '- Prefer code_outline over full Read when exploring unfamiliar files',
    '- Use Read with offset/limit for specific sections, not entire large files',
    '- Use code_search to find symbols instead of grep/Read scanning',
    '- For MCP tools with pagination (session_msgs, mem_list), always set limit and max_chars',
    '</context-efficiency>',
  ].join('\n');

  const appendParts: string[] = [];
  if (sessionContextParts.length > 0) {
    appendParts.push(`<session-context>\n${sessionContextParts.join('\n')}\n</session-context>`);
  }
  appendParts.push(contextEfficiencyGuidance);

  sdkOptions.systemPrompt = {
    type: 'preset',
    preset: 'claude_code', // Required to use CLAUDE.md
    append: appendParts.join('\n\n'),
  };

  // Map setting sources for CLAUDE.md loading
  // This loads CLAUDE.md from project, user (~/.config/claude/CLAUDE.md), and local directories
  sdkOptions.settingSources = ['project', 'user', 'local'];

  // Map resume session
  if (sessionId) {
    sdkOptions.resume = sessionId;
  }

  // Map resumeSessionAt for conversation rewind
  if (options.resumeSessionAt) {
    sdkOptions.resumeSessionAt = options.resumeSessionAt;
  }

  // Apply Options-level fields from user's settings.json that the SDK
  // doesn't load via settingSources (they're on Options, not Settings)
  const userOptions = getUserOptionsFromSettings();
  if (userOptions.skipWebFetchPreflight !== undefined) {
    sdkOptions.skipWebFetchPreflight = userOptions.skipWebFetchPreflight;
  }

  // Enable file checkpointing so SDK sessions generate file-history-snapshot
  // entries in the JSONL, enabling the Files tab to show changed files.
  sdkOptions.enableFileCheckpointing = true;

  return sdkOptions;
}

/**
 * Executes a Claude query using the SDK
 */
async function queryClaudeSDK(
  command: string,
  options: ClaudeOptions = {},
  ws: WebSocket | MessageWriter
): Promise<void> {
  const { sessionId } = options;
  let capturedSessionId: string | null | undefined = sessionId;
  let sessionCreatedSent = false;
  let tempImagePaths: string[] = [];
  let tempDir: string | null = null;
  let persistentWrapper: PersistentQueryWrapper | null = null;

  try {
    // Sanitize/auto-resolve resumeSessionAt for resumed sessions to prevent the
    // SDK from rejecting our resume target with "No message found with
    // message.uuid of: <uuid>".  The SDK's loadConversationForResume prunes
    // api_error turns and turns interrupted mid-stream (stop_reason === null);
    // a UUID that survives in our JSONL may not survive in SDK's w.messages.
    //
    //   - No explicit resumeSessionAt → pick the latest valid leaf.
    //   - Explicit resumeSessionAt (rewind from UI) → validate it; if pruned,
    //     fall back to the nearest valid leaf before it.
    if (sessionId && options.cwd) {
      try {
        if (!options.resumeSessionAt) {
          const leafUuid = await getLatestLeafUuid(options.cwd, sessionId);
          if (leafUuid) {
            options.resumeSessionAt = leafUuid;
            log.debug('Auto-resolved resumeSessionAt', { sessionId, leafUuid });
          }
        } else {
          const original = options.resumeSessionAt;
          const validated = await validateResumeUuid(options.cwd, sessionId, original);
          if (validated && validated !== original) {
            log.info('Sanitized explicit resumeSessionAt (target was pruned by SDK)', {
              sessionId,
              original,
              validated,
            });
            options.resumeSessionAt = validated;
          } else if (!validated) {
            // Candidate not found in JSONL at all — likely stale UI state.
            // Fall back to latest valid leaf rather than letting the SDK error.
            const fallback = await getLatestLeafUuid(options.cwd, sessionId);
            log.warn('Explicit resumeSessionAt not found in JSONL, falling back', {
              sessionId,
              original,
              fallback,
            });
            if (fallback) options.resumeSessionAt = fallback;
            else delete options.resumeSessionAt;
          }
        }
      } catch (err) {
        log.warn('Failed to resolve resumeSessionAt, continuing without sanitization', { err });
      }
    }

    // Map CLI options to SDK format
    const sdkOptions = mapCliOptionsToSDK(options);

    // --- Early slash command handling ---
    // Provider passthrough commands (e.g. /compact, /diff, /doctor) must be
    // sent as clean string prompts to the SDK. The SDK's CLI subprocess only
    // parses slash commands from plain strings; AsyncIterable<SDKUserMessage>
    // (used by persistent queries) forwards the text to the model as-is.
    // This check MUST run before knowledge injection / system-reminder
    // appending, which would pollute the command string.
    const rawCommandTrimmed = (command || '').trim();
    if (/^\/\w+/.test(rawCommandTrimmed) && sessionId) {
      const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
      await closePersistentQuery(sessionKey);
      log.info(
        `Slash command detected: ${rawCommandTrimmed.split(/\s/)[0]}, closed persistent query`
      );

      const slashQueryInstance = createSlashCommandQuery({
        finalCommand: rawCommandTrimmed,
        sdkOptions,
      });

      const earlyId = capturedSessionId || options.appSessionId;
      if (earlyId) {
        addSession(
          earlyId,
          slashQueryInstance as QueryInstance,
          [],
          null,
          options.cwd,
          rawCommandTrimmed,
          options.permissionPolicy
        );
      }

      // Simple message loop — no persistent wrapper needed
      const slashIterator = slashQueryInstance as unknown as AsyncIterator<unknown>;
      let slashCapturedSessionId: string | null | undefined = capturedSessionId;
      let slashSessionCreatedSent = false;
      while (true) {
        const { value: message, done } = await slashIterator.next();
        if (done || !message) break;

        const result = processMessage({
          message,
          ws: ws as (WebSocket | MessageWriter) & {
            send?: (data: unknown) => void;
            setSessionId?: (id: string) => void;
          },
          queryInstance: slashQueryInstance,
          options,
          finalCommand: rawCommandTrimmed,
          sessionId,
          capturedSessionId: slashCapturedSessionId,
          sessionCreatedSent: slashSessionCreatedSent,
          tempImagePaths: [],
          tempDir: null,
          isPersistent: false,
        });

        slashCapturedSessionId = result.capturedSessionId ?? slashCapturedSessionId;
        slashSessionCreatedSent = result.sessionCreatedSent;
        if (result.shouldBreak) break;
      }

      handleQueryCompletion({
        isPersistent: false,
        persistentWrapper: null,
        capturedSessionId: slashCapturedSessionId,
        sessionId,
        options,
      });

      sendCompletionEvent({
        ws,
        capturedSessionId: slashCapturedSessionId || undefined,
        sessionId,
        command: rawCommandTrimmed,
      });

      return;
    }

    // --- Clear stale refs after compaction ---
    // After /compact, the entire pre-compact context is gone — both previously
    // injected AND extracted knowledge entries are no longer visible. Clear all
    // refs created before the compact boundary so entries can be re-injected.
    // This is idempotent: once pre-compact refs are cleared, subsequent turns
    // find nothing to clear.
    if (sessionId && options.cwd && options.appSessionId) {
      try {
        const compactTime = await getCompactBoundaryTime(options.cwd, sessionId);
        if (compactTime) {
          const cleared = knowledgeRepo.clearSessionRefsBefore(options.appSessionId, compactTime);
          if (cleared > 0) {
            log.info('Cleared pre-compact session refs', {
              sessionId: options.appSessionId.slice(0, 16),
              cleared,
              compactTime,
            });
          }
        }
      } catch {
        // best-effort
      }
    }

    // --- Knowledge injection (best-effort, never blocks session) ---
    let knowledgeBlock: string | null = null;
    let injectedEntryIds: string[] = [];
    if (options.cwd) {
      try {
        const injConfig = getInjectionConfig();
        if (!injConfig.enabled) {
          log.debug('Knowledge injection disabled via config');
        } else {
          const useLLMSelection = injConfig.llmSelection;
          const effectiveSessionId = options.appSessionId || sessionId;

          // Dedup is now automatic inside buildKnowledgeBlock when sessionId is provided
          const result = await buildKnowledgeBlock(options.cwd, 'claude', command, {
            useLLMSelection,
            sessionId: effectiveSessionId,
          });
          knowledgeBlock = result.block;
          injectedEntryIds = result.injectedEntryIds;
        }
      } catch (err) {
        log.warn('Knowledge injection failed, continuing without', { err });
      }
    }

    // --- Build <system-reminder> with all CCUI metadata ---
    // All CCUI metadata (sender-type, session-identity, ccui-mid, knowledge catalog)
    // lives in a single <system-reminder> block appended to the user message.
    // If the message already contains a <system-reminder> (e.g. from MCP server.py
    // parent identity injection), extract its contents and merge into one block.
    // See also: src/utils/messageConverter.ts (frontend extraction, same patterns)
    {
      const reminderParts: string[] = [];

      // Extract and merge any existing <system-reminder> blocks from the message
      const existingBlocks = command.match(/<system-reminder>([\s\S]*?)<\/system-reminder>/g) || [];
      if (existingBlocks.length > 0) {
        log.info('system-reminder merge: found existing blocks', {
          count: existingBlocks.length,
          previews: existingBlocks.map((b) => b.slice(0, 120)),
        });
        for (const block of existingBlocks) {
          const inner = block.replace(/<\/?system-reminder>/g, '').trim();
          if (inner) reminderParts.push(inner);
        }
        command = command.replace(/\n?<system-reminder>[\s\S]*?<\/system-reminder>/g, '');
      }

      if (options.senderType) {
        reminderParts.push(`<!-- sender-type:${options.senderType} -->`);
      }
      if (options.senderIdentity) {
        const { role, sessionId: sid, projectPath: pp } = options.senderIdentity;
        reminderParts.push(`<!-- session-identity:${role} session=${sid} project=${pp} -->`);
      }
      if (options.clientMessageId) {
        reminderParts.push(`<!-- ccui-mid:${options.clientMessageId} -->`);
      }
      if (knowledgeBlock) {
        reminderParts.push(knowledgeBlock);
      }

      // Session knowledge output prompt — instructs the agent to append a
      // <session_knowledge> block at the end of every response. Injected
      // here (system-reminder) rather than relying solely on CLAUDE.md so
      // the instruction survives compaction and is always visible.
      reminderParts.push(
        [
          '<session-knowledge-prompt>',
          'Append a `<session_knowledge>` block at the END of every response.',
          'Format: `category|title|tags|content` (content is last, may contain `|`).',
          'Categories: fact / decision / gotcha / pattern / preference.',
          "(NOTE: 'reference' is for the auto-memory system, NOT a valid session_knowledge category — never use it here.)",
          'Tags: comma-separated or empty. One entry per line. No newlines in content.',
          "Do NOT join multiple entries with ',' on the same line — each entry must occupy its own line.",
          'Empty block if nothing new: `<session_knowledge>\\n</session_knowledge>`',
          '</session-knowledge-prompt>',
        ].join('\n')
      );

      if (reminderParts.length > 0) {
        command = command + `\n<system-reminder>\n${reminderParts.join('\n')}\n</system-reminder>`;

        log.info('system-reminder: built final block', {
          partCount: reminderParts.length,
          hasSenderType: !!options.senderType,
          hasCcuiMid: !!options.clientMessageId,
          commandTail: command.slice(-400),
        });

        if (knowledgeBlock) {
          log.info('Knowledge injection: embedded catalog in user message', {
            entryCount: injectedEntryIds.length,
            isResume: !!sessionId,
            hasCcuiMid: !!options.clientMessageId,
          });

          // Track which entries were injected into this session
          const effectiveSessionId = options.appSessionId || sessionId;
          if (injectedEntryIds.length > 0 && effectiveSessionId) {
            try {
              knowledgeRepo.addSessionRefs(
                effectiveSessionId,
                injectedEntryIds,
                'injection',
                options.clientMessageId
              );
            } catch (refErr) {
              log.warn('Failed to track injection refs', { err: refErr });
            }
          }
        }
      }
    }

    // AI Master session detection and auto-allow orchestration tools
    // This allows AI Master to use MCP tools without UI approval, solving the
    // circular dependency where AI Master needs to approve child session permissions
    // but its own MCP tool calls would also need approval.
    if (isAIMasterSession(options.cwd)) {
      sdkOptions.allowedTools = [
        ...(sdkOptions.allowedTools || []),
        ...getAIMasterOrchestrationTools(),
      ];
      log.info('Auto-allowing orchestration tools for AI Master session');
    }

    // Load MCP configuration
    const mcpServers = await loadMcpConfig(options.cwd);
    if (mcpServers) {
      // Inject APP_SESSION_ID into claude-code-ui MCP so it can track session refs
      if (mcpServers['claude-code-ui'] && options.appSessionId) {
        mcpServers['claude-code-ui'].env = {
          ...mcpServers['claude-code-ui'].env,
          APP_SESSION_ID: options.appSessionId,
        };
      }
      sdkOptions.mcpServers = mcpServers;
    }

    // Handle images - save to persistent files and create base64 content blocks
    const imageResult = await handleImages(
      command,
      options.images as ImageData[] | undefined,
      options.cwd,
      options.sessionId
    );
    const finalCommand = imageResult.modifiedCommand;
    const imageContentBlocks = imageResult.imageContentBlocks || [];
    // Note: We no longer store these for cleanup since images are now persistent
    // Keep variables for backwards compatibility with session tracking
    tempImagePaths = imageResult.imagePaths;
    tempDir = imageResult.imageDir;

    // Create the canUseTool callback using the tool-executor module
    sdkOptions.canUseTool = createCanUseToolCallback({
      sdkOptions,
      options,
      ws: ws as (WebSocket | MessageWriter) & {
        getSessionId?: () => string | null;
        send?: (data: unknown) => void;
        setSessionId?: (id: string) => void;
      },
      getSessionId: () => capturedSessionId || sessionId || null,
    });

    let queryInstance: unknown;
    let sessionInput: unknown = null;
    let tempSessionKey: string | null = null;

    // All regular messages use Pushable-based persistent Query so that send_msg
    // can inject messages via input.push() without creating a new Query instance.
    // (Slash commands are handled earlier — see "Early slash command handling" above.)
    {
      const result = createPersistentQuerySession({
        finalCommand,
        imageContentBlocks,
        sdkOptions,
        sessionId,
        options,
        ws,
      });
      queryInstance = result.queryInstance;
      sessionInput = result.input;
      persistentWrapper = result.persistentWrapper;
      tempSessionKey = result.tempSessionKey;

      // If the persistent query was reused, the message has already been pushed
      // to the existing input stream.  The original message loop (from the first
      // queryClaudeSDK call) is still running on this iterator and will pick up
      // the pushed message.  Starting a second loop here would create two
      // competing consumers on the same async iterator — only one would receive
      // each SDK message, causing lost/stuck responses.
      if (result.reused) {
        log.debug('Persistent query reused — skipping duplicate message loop');

        // Update the live sdkOptions in-place so the canUseTool closure
        // (which captured this object by reference) sees the latest permissions.
        // This is critical for send_msg resume: the caller may supply
        // updated toolsSettings from user-level provider_settings.
        if (persistentWrapper) {
          const liveOpts = persistentWrapper.options;
          if (sdkOptions.allowedTools) {
            liveOpts.allowedTools = sdkOptions.allowedTools;
          }
          if (sdkOptions.disallowedTools) {
            liveOpts.disallowedTools = sdkOptions.disallowedTools;
          }
          if (sdkOptions.permissionMode) {
            liveOpts.permissionMode = sdkOptions.permissionMode;
          }
          log.debug('Updated persistent query sdkOptions with latest permissions', {
            allowedCount: liveOpts.allowedTools?.length,
            disallowedCount: liveOpts.disallowedTools?.length,
            permissionMode: liveOpts.permissionMode,
          });
        }
        // Mark session as running again so the sidebar shows blue
        const activeKey = capturedSessionId || options.appSessionId;
        if (activeKey) {
          updateSessionStatus(activeKey, 'running');
          // Broadcast session.status(isProcessing: true) so the frontend clears
          // its abortedSessionIds set and renders events from the new turn.
          const maybeSender = ws as { send?: (data: unknown) => void };
          maybeSender.send?.({
            type: 'session.status',
            provider: 'claude',
            sessionId: activeKey,
            isProcessing: true,
            timestamp: Date.now(),
          });
        }
        return;
      }
    }

    // Track the query instance for abort capability
    // Register immediately with whichever ID is available so abort can always find it.
    // For new sessions: appSessionId is available but provider sessionId is not yet known.
    // For resumed sessions: both are available.
    const earlySessionId = capturedSessionId || options.appSessionId;
    if (earlySessionId) {
      addSession(
        earlySessionId,
        queryInstance as QueryInstance,
        tempImagePaths,
        tempDir,
        options.cwd,
        finalCommand || command,
        options.permissionPolicy,
        sessionInput as Pushable<SDKUserMessage> | undefined
      );
    }

    // Process streaming messages
    log.debug(`Starting persistent message loop for session: ${capturedSessionId || 'NEW'}`);

    // Run the persistent message loop (all sessions use persistent queries)
    const loopResult: MessageLoopResult = await runPersistentMessageLoop({
      queryInstance,
      ws: ws as (WebSocket | MessageWriter) & {
        send?: (data: unknown) => void;
        setSessionId?: (id: string) => void;
      },
      options,
      finalCommand: finalCommand || command,
      sessionId,
      capturedSessionId,
      sessionCreatedSent,
      tempImagePaths,
      tempDir,
      persistentWrapper: persistentWrapper!,
      tempSessionKey,
    });

    capturedSessionId = loopResult.capturedSessionId;
    sessionCreatedSent = loopResult.sessionCreatedSent;

    // Handle completion
    handleQueryCompletion({
      isPersistent: !!persistentWrapper,
      persistentWrapper,
      capturedSessionId,
      sessionId,
      options,
    });

    // Clean up temporary image files
    await cleanupTempFiles(tempImagePaths, tempDir);

    // Send completion event
    sendCompletionEvent({
      ws,
      capturedSessionId: capturedSessionId || undefined,
      sessionId,
      command,
    });
  } catch (error: unknown) {
    const errorObj = error instanceof Error ? error : new Error(getErrorMessage(error));
    log.error('SDK query error:', { err: errorObj });

    // Handle error completion
    handleQueryError({
      isPersistent: !!persistentWrapper,
      capturedSessionId,
      sessionId,
      options,
    });

    // Clean up temporary image files on error
    await cleanupTempFiles(tempImagePaths, tempDir);

    // Improve error message for common SDK errors
    let errorMessage = getErrorMessage(error);
    if (errorMessage && errorMessage.includes('Stream closed')) {
      errorMessage = 'Tool permission request failed: The request timed out. Please try again.';
    }

    // Send error to WebSocket
    sendErrorEvent({
      ws,
      error: errorObj,
      capturedSessionId: capturedSessionId || undefined,
      sessionId,
    });

    throw errorObj;
  }
}

/**
 * Aborts an active SDK session
 */
async function abortClaudeSDKSession(sessionId: string): Promise<boolean> {
  const session = getSession(sessionId);

  if (!session) {
    log.debug(`Session ${sessionId} not found`);
    return false;
  }

  // Check if the session is already completed or failed - no need to abort
  if (session.status === 'completed' || session.status === 'failed') {
    log.debug(`Session ${sessionId} already ${session.status}, skipping abort`);
    return true;
  }

  try {
    log.info(`Aborting SDK session: ${sessionId}`);

    // Mark session as aborted BEFORE close to prevent the message loop
    // from sending any further messages to the frontend
    markSessionAborted(sessionId);

    // S3 Event Bus — emit session_aborted right after the marker is set.
    // sessionId here may be either an app session id or provider session id;
    // we surface whatever we have. Best-effort helper isolates Bus failures.
    emitSessionAborted({
      appSessionId: sessionId,
      projectPath: session.projectPath ?? null,
      model: null,
    });

    // Use query.close() to forcefully terminate the underlying process.
    // Unlike interrupt() which only sends a control message, close()
    // terminates the CLI subprocess and cleans up all resources.
    const query = session.instance;
    try {
      query.close();
      log.info(`Session ${sessionId} closed successfully`);
    } catch (closeError: unknown) {
      const closeMessage = getErrorMessage(closeError);
      // Process may have already exited
      if (
        closeMessage.includes('ProcessTransport is not ready') ||
        closeMessage.includes('Cannot write to terminated process') ||
        closeMessage.includes('already') ||
        closeMessage.includes('closed')
      ) {
        log.debug(`Session ${sessionId} already closed or process exited, continuing cleanup`);
      } else {
        log.warn(`Session ${sessionId} close error (non-fatal): ${closeMessage}`);
      }
    }

    // As a fallback, ensure the child process is killed if still alive
    const transport = query?.transport;
    if (transport?.child && !transport.child.killed && transport.child.exitCode === null) {
      log.info(`Session ${sessionId} child process still alive after close, sending SIGTERM`);
      transport.child.kill?.('SIGTERM');
    }

    // Clean up temporary image files
    await cleanupTempFiles(session.tempImagePaths, session.tempDir);

    // Clean up persistent query to prevent stale reuse after abort
    if (session.projectPath) {
      const sessionKey = `${session.projectPath}-${sessionId}`;
      await closePersistentQuery(sessionKey);
    }

    // Remove from in-memory active sessions so it no longer appears as "active"
    // in sessions.active broadcasts and sidebar after refresh
    removeSession(sessionId);

    // Clean up response metrics timing state to prevent stale entries
    cleanupQueryTiming(sessionId);

    // Persist the aborted status to the database so it survives page refresh
    try {
      await appSessionRepository.update(sessionId, { status: 'aborted' });
    } catch {
      // sessionId might be provider session ID, not app session ID - non-fatal
    }

    return true;
  } catch (error: unknown) {
    log.error(`Error aborting session ${sessionId}:`, {
      err: error instanceof Error ? error : new Error(getErrorMessage(error)),
    });
    // Even on error, try to clean up the session state
    try {
      await cleanupTempFiles(session.tempImagePaths, session.tempDir);
      if (session.projectPath) {
        const sessionKey = `${session.projectPath}-${sessionId}`;
        await closePersistentQuery(sessionKey);
      }
      removeSession(sessionId);
      try {
        await appSessionRepository.update(sessionId, { status: 'aborted' });
      } catch {
        // non-fatal
      }
    } catch (cleanupError: unknown) {
      log.error(`Error during cleanup of session ${sessionId}:`, {
        err:
          cleanupError instanceof Error ? cleanupError : new Error(getErrorMessage(cleanupError)),
      });
    }
    return false;
  }
}

export { mapCliOptionsToSDK, queryClaudeSDK, abortClaudeSDKSession };
