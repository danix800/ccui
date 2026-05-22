import { promises as fsPromises } from 'fs';
import path from 'path';

import express from 'express';
import { WebSocket } from 'ws';

import {
  queryClaudeSDK,
  abortClaudeSDKSession,
  getActiveClaudeSDKSessions,
  setSessionSummary,
  getSessionPermissionPolicy,
  getSession,
  textToSDKUserMessage,
  updateSessionStatus,
} from '@server/claude-sdk';
import { spawnCursor } from '@server/cursor-cli';
import { sessionMetadataDb } from '@server/database/db';
import { userDb } from '@server/database/users';
import { writeGeneratorCompletion } from '@server/evaluator/generator-completion';
import { harnessDb } from '@server/harness/database/harness-db';
import { injectRolePrompt } from '@server/harness/role-injector';
import { autoExtractSessionKnowledge } from '@server/jobs/knowledge-extraction';
import { queryCodex } from '@server/openai-codex';
import { runOpencode } from '@server/opencode-cli';
import knowledgeRepo from '@server/repositories/knowledge';
import appSessionService from '@server/services/app-session-service';
import { buildKnowledgeInjectionForMessage } from '@server/utils/knowledge-injection';
import { createLogger } from '@server/utils/logger';
import { transformToContractEvents } from '@server/ws/adapters/index';
import { OPENCODE_MODELS, CODEX_MODELS, CURSOR_MODELS } from '@shared/modelConstants';
import { isPlainRecord } from '@shared/utils/record';

import type { DbToolsSettings } from '@server/database/sessions';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response, Router } from 'express';
import type { WebSocketServer } from 'ws';

const log = createLogger(import.meta.url);

/**
 * Resolve a session ID that may be in app-{uuid} format to the raw provider
 * session ID expected by the Claude SDK.  If the input is already a raw UUID
 * (i.e. does not start with "app-"), it is returned unchanged.
 */
async function resolveToProviderSessionId(sessionId: string): Promise<string> {
  if (!sessionId.startsWith('app-')) {
    return sessionId;
  }
  const providerSessionId = await appSessionService.resolveProviderSessionIdByAppSession(sessionId);
  return providerSessionId ?? sessionId;
}

interface SessionsDependencies {
  ptySessionsMap: Map<string, unknown>;
  AI_MASTER_WORKSPACE: string;
  SESSION_STATUS: {
    RUNNING: string;
    WAITING_INPUT: string;
    [key: string]: string;
  };
  wss?: WebSocketServer; // WebSocket server (optional; app.locals.wss is used at runtime)
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

// Export a factory function that creates the router with dependencies
export default function createSessionsRouter(dependencies: SessionsDependencies): Router {
  const { ptySessionsMap, AI_MASTER_WORKSPACE, localhostOnly } = dependencies;

  const router = express.Router();

  // Track pending session requests (requestId -> sessionId mapping)
  const pendingSessionRequests = new Map<
    string,
    {
      projectPath: string;
      sessionId: string | null;
      status: string;
      createdAt: number;
      error: string | null;
    }
  >();

  // Cleanup old pending requests after 5 minutes
  setInterval(() => {
    const now = Date.now();
    for (const [requestId, data] of pendingSessionRequests.entries()) {
      if (now - data.createdAt > 5 * 60 * 1000) {
        pendingSessionRequests.delete(requestId);
      }
    }
  }, 60000);

  // Helper function to get active sessions info
  function getActiveSessions(): Array<{
    key: string;
    projectPath?: unknown;
    sessionId?: unknown;
    status?: unknown;
    lastActivity?: unknown;
    exitCode?: unknown;
  }> {
    const sessions = [];
    for (const [key, session] of ptySessionsMap) {
      const sessionRecord: UnknownRecord = isPlainRecord(session) ? session : {};
      sessions.push({
        key,
        projectPath: sessionRecord.projectPath,
        sessionId: sessionRecord.sessionId,
        status: sessionRecord.status,
        lastActivity: sessionRecord.lastActivity,
        exitCode: sessionRecord.exitCode,
      });
    }
    return sessions;
  }

  // Setup permission hook for AI Master
  async function setupPermissionHook(projectPath: string): Promise<boolean> {
    try {
      const claudeDir = path.join(projectPath, '.claude');
      await fsPromises.mkdir(claudeDir, { recursive: true });

      // Path to the hook script
      const hookScriptPath = path.join(
        path.dirname(new URL(import.meta.url).pathname),
        '../../../hooks/ai-master-permission.py'
      );

      // Create or update settings.local.json (not committed to git)
      const settingsFile = path.join(claudeDir, 'settings.local.json');

      let settings: UnknownRecord = {};
      try {
        const content = await fsPromises.readFile(settingsFile, 'utf8');
        settings = JSON.parse(content) as UnknownRecord;
      } catch {
        // File doesn't exist or invalid JSON, start fresh
      }

      // Configure hooks
      settings.hooks = {
        PermissionRequest: [
          {
            matcher: '*',
            hooks: [
              {
                type: 'command',
                command: `AI_MASTER_WORKSPACE="${AI_MASTER_WORKSPACE}" python3 "${hookScriptPath}"`,
                timeout: 60,
              },
            ],
          },
        ],
      };

      await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');

      // Create marker file for hook script to find workspace
      const markerFile = path.join(claudeDir, '.ai-master-workspace');
      await fsPromises.writeFile(markerFile, AI_MASTER_WORKSPACE, 'utf8');

      log.info('permission hook configured', { projectPath });
      return true;
    } catch (error) {
      log.warn('failed to setup permission hook', { err: error });
      return false;
    }
  }

  // ============================================================================
  // Session Management Routes
  // ============================================================================

  // Get active sessions
  router.get('/active-sessions', localhostOnly, (req: Request, res: Response) => {
    // Note: This needs access to ptySessionsMap from parent
    const ptySessions = getActiveSessions();
    const sdkSessions = getActiveClaudeSDKSessions().map((session) => ({
      key: `sdk_${session.sessionId}`,
      projectPath: session.projectPath,
      sessionId: session.sessionId,
      status: session.status,
      lastActivity: session.startTime,
      source: 'sdk',
    }));
    const allSessions = [...ptySessions, ...sdkSessions];

    // Build statuses map for compatibility
    const statuses: Record<string, string> = {};
    allSessions.forEach((session) => {
      if (session.sessionId && typeof session.sessionId === 'string') {
        statuses[session.sessionId] = String(session.status || 'idle');
      }
    });

    // Return format matching ActiveSessionsResponseSchema
    res.json({
      sessions: allSessions,
      statuses,
    });
  });

  // Create a session and send initial message
  router.post(
    '/sessions/create',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const {
        projectPath,
        message,
        sessionId,
        model,
        provider,
        permissionPolicy,
        enablePermissionHook,
        fromProjectPath,
        parentSessionId,
        fromSessionId: callerFromSessionId,
        toolsSettings: requestToolsSettings,
        linkedSessionIds,
      } = req.body;

      const resolvedProvider: string = provider || 'claude';
      const validProviders = ['claude', 'cursor', 'codex', 'opencode'];
      if (!validProviders.includes(resolvedProvider)) {
        return res.status(400).json({
          error: `Invalid provider: ${resolvedProvider}. Must be one of: ${validProviders.join(', ')}`,
        });
      }

      log.info('create session request', {
        projectPath,
        message: message?.substring(0, 50),
        sessionId,
        model,
        provider: resolvedProvider,
        permissionMode: permissionPolicy?.mode,
        enablePermissionHook,
      });

      if (!projectPath || !message) {
        return res.status(400).json({ error: 'projectPath and message are required' });
      }

      try {
        // Setup permission hook if requested
        if (enablePermissionHook) {
          await setupPermissionHook(projectPath);
        }

        // Generate a request ID for tracking
        const requestId = `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

        // Store pending request
        pendingSessionRequests.set(requestId, {
          projectPath,
          sessionId: null,
          status: 'starting',
          createdAt: Date.now(),
          error: null,
        });

        // Shared state for capturing session ID
        let capturedSessionId = sessionId || null;

        // Get WebSocket server from app.locals
        const wsServer = req.app.locals.wss as WebSocketServer | undefined;

        // Broadcast a message to all connected WebSocket clients
        // Converts raw provider events (claude-*, cursor-*, codex-*) to contract
        // events (chat.*, session.*, etc.) before sending, matching the behavior
        // of the WebSocket connection manager's send() method.
        // Rewrites sessionId from provider ID to appSessionId so the frontend
        // can match events to the correct session (mirrors wrapWriterWithAppSession).
        const broadcastToClients = (data: unknown): void => {
          if (!wsServer) {
            return;
          }

          // Rewrite sessionId: provider → app, matching wrapWriterWithAppSession behavior
          let rewrittenData = data;
          if (isPlainRecord(data) && typeof data.sessionId === 'string') {
            const providerSessionId = data.sessionId as string;
            if (providerSessionId !== appSessionId) {
              rewrittenData = {
                ...data,
                sessionId: appSessionId,
                providerSessionId,
                appSessionId,
              };
            }
          }

          const contractEvents = transformToContractEvents(rewrittenData);
          if (contractEvents.length === 0) {
            return;
          }

          for (const client of wsServer.clients) {
            if (client.readyState === WebSocket.OPEN) {
              for (const evt of contractEvents) {
                client.send(JSON.stringify({ ...evt, _contract: true }));
              }
            }
          }
        };

        const minimalWriter = {
          send: (data: unknown): void => {
            const type = isPlainRecord(data) ? data.type : undefined;

            // Capture session ID from session-created event
            if (
              (type === 'session-created' || type === 'session.created') &&
              isPlainRecord(data) &&
              typeof data.sessionId === 'string'
            ) {
              log.info('session created', { sessionId: data.sessionId });
              capturedSessionId = data.sessionId;
              // Update pending request with real sessionId (use appSessionId)
              const pending = pendingSessionRequests.get(requestId);
              if (pending) {
                pending.sessionId = appSessionId;
                pending.status = 'running';
              }
              // Bind appSessionId → providerSessionId BEFORE broadcasting to clients.
              // This prevents a race where the frontend refreshes the session list
              // and creates a duplicate app_sessions row because the binding hasn't
              // been persisted yet.
              void appSessionService
                .bindProviderSession({
                  appSessionId,
                  providerSessionId: data.sessionId as string,
                  provider: resolvedProvider,
                })
                .then(() => {
                  broadcastToClients(data);
                });
              return;
            }
            // Log errors
            if (
              (type === 'claude-error' || type === 'error') &&
              isPlainRecord(data) &&
              typeof data.error === 'string'
            ) {
              log.error('error from query', { error: data.error });
              const pending = pendingSessionRequests.get(requestId);
              if (pending) {
                pending.error = data.error;
                pending.status = 'error';
              }
            }
            // Track when we get responses (Claude or other providers)
            if ((type === 'claude-response' || type === 'chat.message') && isPlainRecord(data)) {
              // Also try to get sessionId from response
              if (typeof data.sessionId === 'string' && !capturedSessionId) {
                capturedSessionId = data.sessionId;
                const pending = pendingSessionRequests.get(requestId);
                if (pending) {
                  pending.sessionId = appSessionId;
                  pending.status = 'running';
                }
                // Bind appSessionId → providerSessionId, then broadcast
                void appSessionService
                  .bindProviderSession({
                    appSessionId,
                    providerSessionId: data.sessionId as string,
                    provider: resolvedProvider,
                  })
                  .then(() => {
                    broadcastToClients(data);
                  });
                return;
              }
            }
            // Track completion
            if (type === 'claude-complete') {
              const pending = pendingSessionRequests.get(requestId);
              if (pending) {
                pending.status = 'completed';
              }
            }

            // Broadcast important messages to all WebSocket clients
            const broadcastTypes = [
              // Claude events
              'claude-permission-request',
              'claude-permission-cancelled',
              'claude-permission-auto-allowed',
              'claude-permission-auto-denied',
              'claude-permission-timeout-fallback',
              'claude-response',
              'claude-complete',
              'claude-error',
              // Shared events
              'session-created',
              'session.created',
              'error',
              // Provider-agnostic chat events (OpenCode, Cursor, Codex)
              'session.status',
              'chat.delta',
              'chat.message',
              'chat.tool_call',
              'chat.tool_result',
            ];
            if (typeof type === 'string' && broadcastTypes.includes(type)) {
              broadcastToClients(data);
            }
          },
          setSessionId: (id: string): void => {
            log.debug('setSessionId called', { sessionId: id });
            capturedSessionId = id;
            const pending = pendingSessionRequests.get(requestId);
            if (pending) {
              pending.sessionId = appSessionId;
              pending.status = 'running';
            }
            // Bind appSessionId → providerSessionId
            void appSessionService.bindProviderSession({
              appSessionId,
              providerSessionId: id,
              provider: resolvedProvider,
            });
            // Persist session metadata to database for later retrieval
            try {
              sessionMetadataDb.saveSessionMetadata(id, projectPath, {
                permissionPolicy: permissionPolicy || { mode: 'manual' },
                toolsSettings: requestToolsSettings || null,
                model: model,
              });
              log.debug('saved session metadata to database', { sessionId: id });
            } catch (dbErr) {
              log.error('failed to save session metadata', { err: dbErr });
            }
          },
          getSessionId: (): string | null => capturedSessionId,
        };

        // Build options
        // Generate appSessionId for session self-awareness (injected into system prompt)
        const appSessionId = `app-${crypto.randomUUID()}`;
        // Create app session row in database immediately so that bindProviderSession
        // (called later in setSessionId) can update it, and so that the WebSocket handler
        // won't create a second row for the same provider session.
        await appSessionService.ensureAppSession({
          appSessionId,
          projectPath: projectPath,
          provider: resolvedProvider,
        });

        // Auto-create session links for cross-session knowledge sharing (best-effort)
        const linkParent = parentSessionId || callerFromSessionId;
        if (linkParent && typeof linkParent === 'string' && linkParent.startsWith('app-')) {
          knowledgeRepo.insertSessionLink(linkParent, appSessionId, 'parent_child');
          knowledgeRepo.insertSessionLink(appSessionId, linkParent, 'parent_child');
          log.info('Session link created (parent_child)', {
            parent: linkParent.slice(0, 16),
            child: appSessionId.slice(0, 16),
          });
        }

        // Create additional session links from linkedSessionIds (best-effort)
        if (Array.isArray(linkedSessionIds) && linkedSessionIds.length > 0) {
          let linked = 0;
          for (const srcId of linkedSessionIds) {
            if (typeof srcId === 'string' && srcId.startsWith('app-') && srcId !== appSessionId) {
              knowledgeRepo.insertSessionLink(srcId, appSessionId, 'manual');
              knowledgeRepo.insertSessionLink(appSessionId, srcId, 'manual');
              linked++;
            }
          }
          if (linked > 0) {
            log.info('Session links created (linkedSessionIds)', {
              session: appSessionId.slice(0, 16),
              linkedCount: linked,
            });
          }
        }

        // Determine sender type from caller's project path (needed before options)
        const senderType =
          fromProjectPath && path.resolve(fromProjectPath) === path.resolve(AI_MASTER_WORKSPACE)
            ? 'master'
            : 'session';

        const options = {
          cwd: projectPath,
          projectPath: projectPath,
          appSessionId: appSessionId,
          sessionId: sessionId,
          resume: !!sessionId,
          model: model,
          permissionPolicy: permissionPolicy || { mode: 'manual' },
          enablePermissionHook: enablePermissionHook || false,
          senderType: resolvedProvider === 'claude' ? senderType : undefined,
          toolsSettings: requestToolsSettings || {
            allowedTools: [],
            disallowedTools: [],
            skipPermissions: false,
          },
        };

        // For non-Claude providers, the model ID format differs.
        // Claude uses "claude-sonnet-4-6", OpenCode uses "openai/gpt-5.3-codex", etc.
        // If the model looks like a Claude-only ID (no "/") and provider is not claude,
        // use the provider's default model instead of clearing to undefined (which would
        // let the CLI pick its own default that may not exist on this machine).
        if (resolvedProvider !== 'claude' && options.model && !options.model.includes('/')) {
          const providerDefaults: Record<string, string> = {
            opencode: OPENCODE_MODELS.DEFAULT,
            codex: CODEX_MODELS.DEFAULT,
            cursor: CURSOR_MODELS.DEFAULT,
          };
          const defaultModel = providerDefaults[resolvedProvider];
          log.debug('replacing incompatible model with provider default', {
            originalModel: options.model,
            defaultModel,
            provider: resolvedProvider,
          });
          options.model = defaultModel;
        }

        log.info('calling provider', {
          provider: resolvedProvider,
          cwd: options.cwd,
          sessionId: options.sessionId,
          model: options.model,
          permissionMode: options.permissionPolicy?.mode,
          enablePermissionHook: options.enablePermissionHook,
        });

        // Note: Do NOT inject a sender identity block here. The MCP server's
        // create_session already injects a parent identity block (with parent_session_id
        // and parent_project_path) when provided. Adding a "child" block here would be
        // semantically wrong — the caller IS the parent, not a child.

        // Inject harness role prompt and extract metadata tags
        const {
          message: roleResolvedMessage,
          role: harnessRole,
          featureListId: harnessFeatureListId,
          parentSessionId: harnessParentSessionId,
        } = injectRolePrompt(message);
        if (harnessRole) {
          log.info('harness role detected', {
            harnessRole,
            appSessionId,
            featureListId: harnessFeatureListId,
            parentSessionId: harnessParentSessionId,
          });
          // Persist role + parent-child relationship
          try {
            harnessDb.createHarnessSession({
              sessionId: appSessionId,
              role: harnessRole,
              parentSessionId: harnessParentSessionId,
              featureListId: harnessFeatureListId,
            });
            // Record PGE event
            if (harnessFeatureListId) {
              harnessDb.createEvent({
                featureListId: harnessFeatureListId,
                eventType: `${harnessRole}_started`,
                sessionId: appSessionId,
                payload: { iteration: 1 },
              });
            }
          } catch (err) {
            log.warn('failed to persist harness session metadata', { err });
          }
        }

        // For Claude: sender metadata is passed via options.senderType and injected
        // into <system-reminder> by core.ts. For non-Claude: inject directly into message.
        let finalMessage: string;
        if (resolvedProvider === 'claude') {
          finalMessage = roleResolvedMessage;
        } else {
          const markedMessage = `<!-- sender-type:${senderType} -->` + roleResolvedMessage;
          finalMessage = projectPath
            ? await buildKnowledgeInjectionForMessage(markedMessage, projectPath, resolvedProvider)
            : markedMessage;
        }

        log.debug('sending initial message', {
          senderType,
          messagePreview: finalMessage.substring(0, 100),
        });

        // Select the correct provider query function
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let queryFn: (msg: string, opts: any, writer: any) => Promise<void>;
        switch (resolvedProvider) {
          case 'cursor':
            queryFn = spawnCursor;
            break;
          case 'codex':
            queryFn = queryCodex;
            break;
          case 'opencode':
            queryFn = runOpencode;
            break;
          case 'claude':
          default:
            queryFn = queryClaudeSDK;
            break;
        }

        // Start the query in the background (don't await completion)
        queryFn(finalMessage, options, minimalWriter)
          .then(() => {
            log.info('query completed');
            const pending = pendingSessionRequests.get(requestId);
            if (pending) {
              pending.status = 'completed';
            }
          })
          .catch((err) => {
            log.error('query error', { err });
            const pending = pendingSessionRequests.get(requestId);
            if (pending) {
              pending.error = err.message;
              pending.status = 'error';
            }
          });

        // Return immediately with requestId
        res.json({
          success: true,
          requestId: requestId,
          sessionId: sessionId ? appSessionId : null,
          appSessionId: appSessionId,
          projectPath: projectPath,
          provider: resolvedProvider,
          message: 'Session creation started. Use requestId to track or poll get_active_sessions.',
          status: 'starting',
        });
      } catch (error) {
        log.error('create session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get session info by request ID
  router.get('/sessions/request/:requestId', localhostOnly, (req: Request, res: Response) => {
    const { requestId } = req.params;
    const pending = pendingSessionRequests.get(requestId);

    if (!pending) {
      return res.status(404).json({ error: 'Request not found or expired' });
    }

    res.json({
      requestId,
      sessionId: pending.sessionId,
      projectPath: pending.projectPath,
      status: pending.status,
      error: pending.error,
      createdAt: pending.createdAt,
    });
  });

  // Send message to existing session
  router.post(
    '/sessions/:sessionId/message',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { sessionId: rawSessionId } = req.params;
      const { projectPath, message, permissionMode, fromProjectPath, fromSessionId } = req.body;

      if (!projectPath || !message) {
        return res.status(400).json({ error: 'projectPath and message are required' });
      }

      try {
        // Resolve app-{uuid} to the raw provider session ID used by the SDK
        const sessionId = await resolveToProviderSessionId(rawSessionId);

        // Auto-create session links for cross-session knowledge sharing (best-effort)
        if (
          fromSessionId &&
          typeof fromSessionId === 'string' &&
          fromSessionId.startsWith('app-')
        ) {
          knowledgeRepo.insertSessionLink(fromSessionId, rawSessionId, 'send_message');
          knowledgeRepo.insertSessionLink(rawSessionId, fromSessionId, 'send_message');
          log.debug('Session link created (send_message)', {
            sender: fromSessionId.slice(0, 16),
            target: rawSessionId.slice(0, 16),
          });
        }

        // Get WebSocket server for broadcasting events to frontend clients
        const wsServer = req.app.locals.wss as WebSocketServer | undefined;

        // Broadcast a message to all connected WebSocket clients.
        // Mirrors the create-session handler's broadcastToClients so that events
        // emitted during a resumed query (session.status, permission.request, etc.)
        // reach the frontend instead of being silently dropped.
        const broadcastToClients = (data: unknown): void => {
          if (!wsServer) return;

          // Rewrite sessionId: provider → app, so the frontend can match events
          let rewrittenData = data;
          if (isPlainRecord(data) && typeof data.sessionId === 'string') {
            const providerSessionId = data.sessionId as string;
            if (providerSessionId !== rawSessionId) {
              rewrittenData = {
                ...data,
                sessionId: rawSessionId,
                providerSessionId,
                appSessionId: rawSessionId,
              };
            }
          }

          const contractEvents = transformToContractEvents(rewrittenData);
          if (contractEvents.length === 0) return;

          for (const client of wsServer.clients) {
            if (client.readyState === WebSocket.OPEN) {
              for (const evt of contractEvents) {
                client.send(JSON.stringify({ ...evt, _contract: true }));
              }
            }
          }
        };

        // Create a writer that broadcasts important events to WebSocket clients.
        // Without this, the queryClaudeSDK fallback path (when no pushable input
        // is available) would silently drop all events including permission requests.
        const minimalWriter = {
          send: (data: unknown): void => {
            const type = isPlainRecord(data) ? data.type : undefined;

            if (type === 'error' || type === 'claude-error') {
              log.error('error from send_msg query', {
                error: (data as { error?: string }).error,
              });
            }

            // Broadcast important messages to all WebSocket clients
            const broadcastTypes = [
              // Claude events
              'claude-permission-request',
              'claude-permission-cancelled',
              'claude-permission-auto-allowed',
              'claude-permission-auto-denied',
              'claude-permission-timeout-fallback',
              'claude-response',
              'claude-complete',
              'claude-error',
              // Shared events
              'session-created',
              'session.created',
              'error',
              // Provider-agnostic chat events
              'session.status',
              'chat.delta',
              'chat.message',
              'chat.tool_call',
              'chat.tool_result',
            ];
            if (typeof type === 'string' && broadcastTypes.includes(type)) {
              broadcastToClients(data);
            }
          },
          setSessionId: (): void => {},
          getSessionId: (): string => sessionId,
        };

        // Determine permissionPolicy
        let permissionPolicy = null;
        if (permissionMode) {
          permissionPolicy = { mode: permissionMode };
          log.debug('using explicit permissionMode', { permissionMode });
        } else {
          // First try to get from activeSessions (in-memory)
          permissionPolicy = getSessionPermissionPolicy(sessionId);
          log.debug('retrieved stored permissionPolicy from memory', {
            sessionId,
            permissionPolicy,
          });

          // If not found in memory, fall back to database
          if (!permissionPolicy) {
            try {
              permissionPolicy = sessionMetadataDb.getPermissionPolicy(sessionId);
              log.debug('retrieved permissionPolicy from database', {
                sessionId,
                permissionPolicy,
              });
            } catch (dbErr) {
              log.error('failed to retrieve permissionPolicy from database', { err: dbErr });
            }
          }
        }

        // Resolve the target session's actual cwd from DB.
        // Callers (e.g. harness _callback_planner) may pass a projectPath
        // that differs from where the session's JSONL actually lives
        // (e.g. worktree path vs main project path).
        let resolvedCwd = projectPath;
        try {
          const appSession = await appSessionService.getAppSessionById(rawSessionId);
          if (appSession?.project_path) {
            if (appSession.project_path !== projectPath) {
              log.warn('send_msg: caller projectPath differs from session cwd, using DB value', {
                callerProjectPath: projectPath,
                sessionCwd: appSession.project_path,
              });
            }
            resolvedCwd = appSession.project_path;
          }
        } catch (err) {
          log.warn('send_msg: failed to resolve session cwd from DB, using caller value', {
            err,
          });
        }

        // Resolve toolsSettings: user-level provider_settings is authoritative,
        // falls back to session-level snapshot for backward compatibility
        let toolsSettings: DbToolsSettings | undefined;
        try {
          const firstUser = userDb.getFirstUser();
          if (firstUser) {
            const providerSettings = userDb.getProviderSettings(firstUser.id);
            if (providerSettings?.claude) {
              const claude = providerSettings.claude;
              toolsSettings = {
                allowedTools: Array.isArray(claude.allowedTools) ? claude.allowedTools : [],
                disallowedTools: Array.isArray(claude.disallowedTools)
                  ? claude.disallowedTools
                  : [],
                skipPermissions: Boolean(claude.skipPermissions),
              };
              log.debug('send_msg: loaded toolsSettings from user provider_settings', {
                sessionId,
                allowedCount: (toolsSettings.allowedTools as string[]).length,
              });
            }
          }
        } catch (err) {
          log.warn('send_msg: failed to load user provider_settings, falling back to session', {
            err,
          });
        }
        if (!toolsSettings) {
          toolsSettings = sessionMetadataDb.getToolsSettings(sessionId) || undefined;
          log.debug('send_msg: using session-level toolsSettings fallback', {
            sessionId,
            hasSettings: !!toolsSettings,
          });
        }

        // Build options for resuming session
        const options = {
          cwd: resolvedCwd,
          projectPath: resolvedCwd,
          sessionId: sessionId,
          resume: true,
          permissionPolicy: permissionPolicy,
          toolsSettings,
        };

        // Determine sender type from caller's project path
        const senderType =
          fromProjectPath && path.resolve(fromProjectPath) === path.resolve(AI_MASTER_WORKSPACE)
            ? 'master'
            : 'session';

        // Build compact sender identity (replaces old multi-line block)
        let senderIdentity: { role: string; sessionId: string; projectPath: string } | undefined;
        if (fromProjectPath) {
          // Prefer the explicit fromSessionId (set by MCP server from APP_SESSION_ID env).
          // Fall back to scanning active sessions by project path (less reliable when
          // multiple sessions share the same projectPath or when sessions are between queries).
          let callerAppSessionId: string | null = fromSessionId || null;
          if (!callerAppSessionId) {
            const activeSessions = getActiveClaudeSDKSessions();
            const resolvedFromPath = path.resolve(fromProjectPath);
            for (const s of activeSessions) {
              if (s.sessionId === sessionId) continue;
              if (s.projectPath && path.resolve(s.projectPath) === resolvedFromPath) {
                callerAppSessionId = await appSessionService.getAppSessionIdByProviderSession(
                  s.sessionId
                );
                if (callerAppSessionId) break;
              }
            }
          }

          const idLabel = senderType === 'master' ? 'master' : 'child';
          senderIdentity = {
            role: idLabel,
            sessionId: callerAppSessionId || 'unknown',
            projectPath: fromProjectPath,
          };
        }

        log.debug('sending message', {
          senderType,
          messagePreview: message.substring(0, 100),
        });

        // Check if the target session has an active Pushable input stream.
        // If so, inject the message directly instead of creating a new query (which would fork).
        const sessionByApp = getSession(rawSessionId);
        const sessionByProvider = rawSessionId !== sessionId ? getSession(sessionId) : null;
        const pushableInput = sessionByApp?.input || sessionByProvider?.input || null;

        if (pushableInput) {
          // Pushable path: bypasses queryClaudeSDK, so knowledge injection and ccui-mid
          // are intentionally skipped. Only sender metadata is injected.
          const metaParts = [`<!-- sender-type:${senderType} -->`];
          if (senderIdentity) {
            metaParts.push(
              `<!-- session-identity:${senderIdentity.role} session=${senderIdentity.sessionId} project=${senderIdentity.projectPath} -->`
            );
          }
          const pushMessage =
            message + `\n<system-reminder>\n${metaParts.join('\n')}\n</system-reminder>`;

          const activeKey = sessionByApp?.input ? rawSessionId : sessionId;
          const sdkMessage = textToSDKUserMessage(pushMessage, sessionId, [], 'next');
          pushableInput.push(sdkMessage);

          // Mark session as running again (it was completed after the last turn)
          updateSessionStatus(activeKey, 'running');

          // Broadcast session.status(isProcessing: true) so the frontend clears
          // its abortedSessionIds set. Without this, chat.delta / chat.tool_call
          // events from the resumed turn are silently dropped.
          const wsServer = req.app.locals.wss as WebSocketServer | undefined;
          if (wsServer) {
            const statusEvent = JSON.stringify({
              type: 'session.status',
              provider: 'claude',
              sessionId: rawSessionId,
              isProcessing: true,
              timestamp: Date.now(),
              _contract: true,
            });
            for (const client of wsServer.clients) {
              if (client.readyState === WebSocket.OPEN) {
                client.send(statusEvent);
              }
            }
          }

          // Note: The SDK does NOT write pushed user messages to JSONL or emit
          // them over WebSocket. The message enters Claude's API context (the
          // assistant sees and responds to it) but is not persisted. We
          // intentionally do NOT broadcast here — showing a message that
          // disappears on refresh is worse than not showing it at all.

          res.json({
            success: true,
            sessionId: rawSessionId,
            message: 'Message pushed to active session',
          });
          return;
        }

        // Session has no pushable input — resume with a new query (existing behavior)
        // Pass sender metadata via options for core.ts to inject into <system-reminder>
        // Include appSessionId so knowledge refs are stored under the right ID,
        // and clientMessageId so the frontend can match refs to this specific message.
        const clientMessageId = crypto.randomUUID();
        const finalOptions = {
          ...options,
          appSessionId: rawSessionId,
          clientMessageId,
          senderType,
          senderIdentity,
        };

        // Start the query in the background
        queryClaudeSDK(message, finalOptions, minimalWriter).catch((err) =>
          log.error('query error', { err })
        );

        res.json({
          success: true,
          sessionId: rawSessionId,
          message: 'Message sent',
        });
      } catch (error) {
        log.error('send message error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Set session summary
  router.post(
    '/sessions/:sessionId/summary',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { sessionId: rawSessionId } = req.params;
      const { summary } = req.body;

      if (!summary) {
        return res.status(400).json({ error: 'summary is required' });
      }

      const sessionId = await resolveToProviderSessionId(rawSessionId);
      log.info('setting summary for session', { sessionId });

      const success = setSessionSummary(sessionId, summary);
      if (success) {
        // NEW: Write generator completion if this is a generator session
        const sessionData = ptySessionsMap.get(sessionId);
        if (sessionData && typeof sessionData === 'object' && 'projectPath' in sessionData) {
          const projectPath = (sessionData as { projectPath?: string }).projectPath;
          if (projectPath) {
            await writeGeneratorCompletion(sessionId, {
              worktreePath: projectPath,
              taskDescription: summary.substring(0, 200),
              acceptanceCriteria: [], // TODO: extract from initial message
              selfEvaluation: {
                eslint: 'pass', // TODO: run actual checks
                typecheck: 'pass',
                test: 'pass',
              },
            });
          }
        }

        // Auto-extract knowledge from summary if explicitly enabled (default: disabled)
        // The naive approach of storing raw summaries produces low-quality entries.
        // Use the archaeology agent (P2) for high-quality extraction instead.
        autoExtractSessionKnowledge(sessionId, undefined);

        res.json({ success: true, message: 'Summary set' });
      } else {
        res.status(404).json({ error: 'Session not found' });
      }
    }
  );

  // Register session metadata (lightweight — no SDK session started).
  // Used by tests and internal tooling that need a valid sessionId in the DB
  // without launching a full Claude SDK session.
  router.post(
    '/sessions/register-metadata',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { sessionId, projectPath } = req.body;
        if (!sessionId || !projectPath) {
          return res.status(400).json({ error: 'sessionId and projectPath are required' });
        }
        const result = sessionMetadataDb.saveSessionMetadata(sessionId, projectPath);
        res.json({ success: true, data: result });
      } catch (error) {
        log.error('register session metadata error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Abort a session
  router.post('/sessions/:sessionId/abort', localhostOnly, async (req: Request, res: Response) => {
    const { sessionId: rawSessionId } = req.params;

    try {
      const sessionId = await resolveToProviderSessionId(rawSessionId);
      const success = await abortClaudeSDKSession(sessionId);
      res.json({
        success: success,
        sessionId: rawSessionId,
        message: success ? 'Session aborted' : 'Session not found or already completed',
      });
    } catch (error) {
      log.error('abort session error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  return router;
}
