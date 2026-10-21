// server/services/session-orchestrator.ts

import crypto from 'crypto';
import path from 'path';

import {
  queryClaudeSDK,
  getActiveClaudeSDKSessions,
  getSessionPermissionPolicy,
  getSession,
  textToSDKUserMessage,
  updateSessionStatus,
} from '@server/claude-sdk';
import { spawnCursor } from '@server/cursor-cli';
import { sessionMetadataDb } from '@server/database/db';
import { userDb } from '@server/database/users';
import { runDsh } from '@server/dsh-cli';
import { harnessDb } from '@server/harness/database/harness-db';
import { injectRolePrompt } from '@server/harness/role-injector';
import { queryCodex } from '@server/openai-codex';
import { runOpencode } from '@server/opencode-cli';
import knowledgeRepo from '@server/repositories/knowledge';
import appSessionService from '@server/services/app-session-service';
import { emitSessionCreated } from '@server/services/session-events';
import { buildKnowledgeInjectionForMessage } from '@server/utils/knowledge-injection';
import { createLogger } from '@server/utils/logger';
import { OPENCODE_MODELS, CODEX_MODELS, CURSOR_MODELS } from '@shared/modelConstants';
import { isPlainRecord } from '@shared/utils/record';

import type { DbToolsSettings } from '@server/database/sessions';
import type { PermissionPolicy } from '@server/domain/session/permission-policy';
import type { Broadcaster } from '@server/services/session-orchestrator-broadcaster';

const log = createLogger(import.meta.url);

export interface CreateSessionInput {
  projectPath: string;
  message: string;
  sessionId?: string;
  model?: string;
  provider?: 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';
  permissionPolicy?: PermissionPolicy;
  enablePermissionHook?: boolean;
  fromProjectPath?: string;
  parentSessionId?: string;
  parentAppSessionId?: string;
  fromSessionId?: string;
  toolsSettings?: DbToolsSettings | null;
  linkedSessionIds?: string[];
}

export interface CreateSessionResult {
  success: true;
  requestId: string;
  sessionId: string | null;
  appSessionId: string;
  projectPath: string;
  provider: string;
  message: string;
  status: 'starting' | 'running' | 'completed' | 'error';
}

export interface SendMessageInput {
  projectPath: string;
  message: string;
  permissionMode?: string;
  fromProjectPath?: string;
  fromSessionId?: string;
}

export interface SendMessageResult {
  success: true;
  sessionId: string;
  message: string;
}

export interface PendingRequest {
  projectPath: string;
  sessionId: string | null;
  status: string;
  createdAt: number;
  error: string | null;
}

export interface SessionOrchestratorDeps {
  ptySessionsMap: Map<string, unknown>;
  AI_MASTER_WORKSPACE: string;
}

export interface SessionOrchestrator {
  createSession(input: CreateSessionInput): Promise<CreateSessionResult>;
  sendMessage(rawSessionId: string, input: SendMessageInput): Promise<SendMessageResult>;
  getPendingRequest(requestId: string): PendingRequest | undefined;
  setBroadcaster(broadcaster: Broadcaster): void;
}

let _singleton: SessionOrchestrator | null = null;

export function getSessionOrchestrator(): SessionOrchestrator {
  if (!_singleton) {
    throw new Error(
      'sessionOrchestrator not initialized. Call initSessionOrchestrator() in server/index.ts before mounting routes.'
    );
  }
  return _singleton;
}

export function initSessionOrchestrator(
  deps: SessionOrchestratorDeps,
  broadcaster: Broadcaster
): SessionOrchestrator {
  _singleton = createSessionOrchestrator(deps);
  _singleton.setBroadcaster(broadcaster);
  return _singleton;
}

async function resolveToProviderSessionId(sessionId: string): Promise<string> {
  if (!sessionId.startsWith('app-')) return sessionId;
  const providerSessionId = await appSessionService.resolveProviderSessionIdByAppSession(sessionId);
  return providerSessionId ?? sessionId;
}

export function createSessionOrchestrator(deps: SessionOrchestratorDeps): SessionOrchestrator {
  const { AI_MASTER_WORKSPACE } = deps;
  const pendingRequests = new Map<string, PendingRequest>();
  let broadcaster: Broadcaster | null = null;
  const noopBroadcast: Broadcaster = () => {};

  const orchestrator: SessionOrchestrator = {
    async createSession(input: CreateSessionInput): Promise<CreateSessionResult> {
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
      } = input;

      const resolvedProvider: string = provider || 'claude';
      const validProviders = ['claude', 'cursor', 'codex', 'opencode', 'dsh'];
      if (!validProviders.includes(resolvedProvider)) {
        throw new Error(
          `Invalid provider: ${resolvedProvider}. Must be one of: ${validProviders.join(', ')}`
        );
      }
      if (!projectPath || !message) {
        throw new Error('projectPath and message are required');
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

      // NOTE: enablePermissionHook side effect (setupPermissionHook) is invoked
      // by the route layer BEFORE calling the service. The service does not
      // import @server/index/ai-master to avoid pulling the entire server
      // entry-point module graph; see routes/internal/sessions.ts where the
      // shim now calls setupPermissionHook before delegating.

      const requestId = `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      pendingRequests.set(requestId, {
        projectPath,
        sessionId: null,
        status: 'starting',
        createdAt: Date.now(),
        error: null,
      });

      let capturedSessionId = sessionId || null;
      const appSessionId = `app-${crypto.randomUUID()}`;
      const activeBroadcaster: Broadcaster = broadcaster ?? noopBroadcast;

      await appSessionService.ensureAppSession({
        appSessionId,
        projectPath,
        provider: resolvedProvider,
      });

      // S3 Event Bus — emit session_created right after the app session
      // row is persisted. Best-effort: helper isolates Bus failures.
      emitSessionCreated({ appSessionId, projectPath, model: model ?? null });

      const linkParent = parentSessionId || callerFromSessionId;
      if (linkParent && typeof linkParent === 'string' && linkParent.startsWith('app-')) {
        knowledgeRepo.insertSessionLink(linkParent, appSessionId, 'parent_child');
        knowledgeRepo.insertSessionLink(appSessionId, linkParent, 'parent_child');
        log.info('Session link created (parent_child)', {
          parent: linkParent.slice(0, 16),
          child: appSessionId.slice(0, 16),
        });
      }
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

      const senderType =
        fromProjectPath && path.resolve(fromProjectPath) === path.resolve(AI_MASTER_WORKSPACE)
          ? 'master'
          : 'session';

      const options = {
        cwd: projectPath,
        projectPath,
        appSessionId,
        sessionId,
        resume: !!sessionId,
        model,
        permissionPolicy: permissionPolicy || { mode: 'manual' },
        enablePermissionHook: enablePermissionHook || false,
        senderType: resolvedProvider === 'claude' ? senderType : undefined,
        toolsSettings: requestToolsSettings || {
          allowedTools: [],
          disallowedTools: [],
          skipPermissions: false,
        },
      };

      if (resolvedProvider !== 'claude' && options.model && !options.model.includes('/')) {
        const providerDefaults: Record<string, string | undefined> = {
          opencode: OPENCODE_MODELS.DEFAULT,
          codex: CODEX_MODELS.DEFAULT,
          cursor: CURSOR_MODELS.DEFAULT,
        };
        // dsh model ids are plain names and must pass through unchanged.
        const fallback = providerDefaults[resolvedProvider];
        if (fallback) options.model = fallback;
      }

      const minimalWriter = {
        send: (data: unknown): void => {
          const type = isPlainRecord(data) ? data.type : undefined;
          if (
            (type === 'session-created' || type === 'session.created') &&
            isPlainRecord(data) &&
            typeof data.sessionId === 'string'
          ) {
            log.info('session created', { sessionId: data.sessionId });
            capturedSessionId = data.sessionId;
            const pending = pendingRequests.get(requestId);
            if (pending) {
              pending.sessionId = appSessionId;
              pending.status = 'running';
            }
            void appSessionService
              .bindProviderSession({
                appSessionId,
                providerSessionId: data.sessionId as string,
                provider: resolvedProvider,
              })
              .then(() => activeBroadcaster(data, appSessionId));
            return;
          }
          if (
            (type === 'claude-error' || type === 'error') &&
            isPlainRecord(data) &&
            typeof data.error === 'string'
          ) {
            log.error('error from query', { error: data.error });
            const pending = pendingRequests.get(requestId);
            if (pending) {
              pending.error = data.error;
              pending.status = 'error';
            }
          }
          if ((type === 'claude-response' || type === 'chat.message') && isPlainRecord(data)) {
            if (typeof data.sessionId === 'string' && !capturedSessionId) {
              capturedSessionId = data.sessionId;
              const pending = pendingRequests.get(requestId);
              if (pending) {
                pending.sessionId = appSessionId;
                pending.status = 'running';
              }
              void appSessionService
                .bindProviderSession({
                  appSessionId,
                  providerSessionId: data.sessionId as string,
                  provider: resolvedProvider,
                })
                .then(() => activeBroadcaster(data, appSessionId));
              return;
            }
          }
          if (type === 'claude-complete') {
            const pending = pendingRequests.get(requestId);
            if (pending) pending.status = 'completed';
          }
          const broadcastTypes = [
            'claude-permission-request',
            'claude-permission-cancelled',
            'claude-permission-auto-allowed',
            'claude-permission-auto-denied',
            'claude-permission-timeout-fallback',
            'claude-response',
            'claude-complete',
            'claude-error',
            'session-created',
            'session.created',
            'error',
            'session.status',
            'chat.delta',
            'chat.message',
            'chat.tool_call',
            'chat.tool_result',
          ];
          if (typeof type === 'string' && broadcastTypes.includes(type)) {
            activeBroadcaster(data, appSessionId);
          }
        },
        setSessionId: (id: string): void => {
          log.debug('setSessionId called', { sessionId: id });
          capturedSessionId = id;
          const pending = pendingRequests.get(requestId);
          if (pending) {
            pending.sessionId = appSessionId;
            pending.status = 'running';
          }
          void appSessionService.bindProviderSession({
            appSessionId,
            providerSessionId: id,
            provider: resolvedProvider,
          });
          try {
            sessionMetadataDb.saveSessionMetadata(id, projectPath, {
              permissionPolicy: permissionPolicy || { mode: 'manual' },
              toolsSettings: requestToolsSettings || null,
              model,
            });
          } catch (dbErr) {
            log.error('failed to save session metadata', { err: dbErr });
          }
        },
        getSessionId: (): string | null => capturedSessionId,
      };

      const {
        message: roleResolvedMessage,
        role: harnessRole,
        featureListId: harnessFeatureListId,
        parentSessionId: harnessParentSessionId,
      } = injectRolePrompt(message);
      if (harnessRole) {
        try {
          harnessDb.createHarnessSession({
            sessionId: appSessionId,
            role: harnessRole,
            parentSessionId: harnessParentSessionId,
            featureListId: harnessFeatureListId,
          });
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

      let finalMessage: string;
      if (resolvedProvider === 'claude') {
        finalMessage = roleResolvedMessage;
      } else {
        const markedMessage = `<!-- sender-type:${senderType} -->` + roleResolvedMessage;
        finalMessage = projectPath
          ? await buildKnowledgeInjectionForMessage(markedMessage, projectPath, resolvedProvider)
          : markedMessage;
      }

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
        case 'dsh':
          queryFn = runDsh;
          break;
        case 'claude':
        default:
          queryFn = queryClaudeSDK;
          break;
      }

      queryFn(finalMessage, options, minimalWriter)
        .then(() => {
          const pending = pendingRequests.get(requestId);
          if (pending) pending.status = 'completed';
        })
        .catch((err) => {
          log.error('query error', { err });
          const pending = pendingRequests.get(requestId);
          if (pending) {
            pending.error = err.message;
            pending.status = 'error';
          }
        });

      return {
        success: true,
        requestId,
        sessionId: sessionId ? appSessionId : null,
        appSessionId,
        projectPath,
        provider: resolvedProvider,
        message: 'Session creation started. Use requestId to track or poll get_active_sessions.',
        status: 'starting',
      };
    },

    async sendMessage(rawSessionId: string, input: SendMessageInput): Promise<SendMessageResult> {
      const { projectPath, message, permissionMode, fromProjectPath, fromSessionId } = input;
      if (!projectPath || !message) {
        throw new Error('projectPath and message are required');
      }

      const sessionId = await resolveToProviderSessionId(rawSessionId);

      if (fromSessionId && typeof fromSessionId === 'string' && fromSessionId.startsWith('app-')) {
        knowledgeRepo.insertSessionLink(fromSessionId, rawSessionId, 'send_message');
        knowledgeRepo.insertSessionLink(rawSessionId, fromSessionId, 'send_message');
      }

      const activeBroadcaster: Broadcaster = broadcaster ?? noopBroadcast;

      const minimalWriter = {
        send: (data: unknown): void => {
          const type = isPlainRecord(data) ? data.type : undefined;
          if (type === 'error' || type === 'claude-error') {
            log.error('error from send_msg query', { error: (data as { error?: string }).error });
          }
          const broadcastTypes = [
            'claude-permission-request',
            'claude-permission-cancelled',
            'claude-permission-auto-allowed',
            'claude-permission-auto-denied',
            'claude-permission-timeout-fallback',
            'claude-response',
            'claude-complete',
            'claude-error',
            'session-created',
            'session.created',
            'error',
            'session.status',
            'chat.delta',
            'chat.message',
            'chat.tool_call',
            'chat.tool_result',
          ];
          if (typeof type === 'string' && broadcastTypes.includes(type)) {
            activeBroadcaster(data, rawSessionId);
          }
        },
        setSessionId: (): void => {},
        getSessionId: (): string => sessionId,
      };

      let permissionPolicy: PermissionPolicy | null = null;
      if (permissionMode) {
        permissionPolicy = { mode: permissionMode as PermissionPolicy['mode'] };
      } else {
        permissionPolicy = getSessionPermissionPolicy(sessionId);
        if (!permissionPolicy) {
          try {
            permissionPolicy = sessionMetadataDb.getPermissionPolicy(sessionId);
          } catch (dbErr) {
            log.error('failed to retrieve permissionPolicy from database', { err: dbErr });
          }
        }
      }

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
        log.warn('send_msg: failed to resolve session cwd from DB, using caller value', { err });
      }

      let toolsSettings: DbToolsSettings | undefined;
      try {
        const firstUser = userDb.getFirstUser();
        if (firstUser) {
          const providerSettings = userDb.getProviderSettings(firstUser.id);
          if (providerSettings?.claude) {
            const claude = providerSettings.claude;
            toolsSettings = {
              allowedTools: Array.isArray(claude.allowedTools) ? claude.allowedTools : [],
              disallowedTools: Array.isArray(claude.disallowedTools) ? claude.disallowedTools : [],
              skipPermissions: Boolean(claude.skipPermissions),
            };
          }
        }
      } catch (err) {
        log.warn('send_msg: failed to load user provider_settings, falling back to session', {
          err,
        });
      }
      if (!toolsSettings) {
        toolsSettings = sessionMetadataDb.getToolsSettings(sessionId) || undefined;
      }

      const options = {
        cwd: resolvedCwd,
        projectPath: resolvedCwd,
        sessionId,
        resume: true,
        permissionPolicy,
        toolsSettings,
      };

      const senderType =
        fromProjectPath && path.resolve(fromProjectPath) === path.resolve(AI_MASTER_WORKSPACE)
          ? 'master'
          : 'session';

      let senderIdentity: { role: string; sessionId: string; projectPath: string } | undefined;
      if (fromProjectPath) {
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

      const sessionByApp = getSession(rawSessionId);
      const sessionByProvider = rawSessionId !== sessionId ? getSession(sessionId) : null;
      const candidateInput = sessionByApp?.input || sessionByProvider?.input || null;

      // Defensive: a Pushable left over from a reaped persistent query is not
      // a live consumer. Treat it as a cache miss so we take the fresh-query
      // path below. Without this guard, push() on a done Pushable would throw
      // (Plan B) or silently drop (pre-fix), breaking the PGE Planner
      // notification path. See docs/superpowers/plans/2026-06-04-pge-notify-deadlock.md.
      const pushableInput = candidateInput && !candidateInput.isDone() ? candidateInput : null;

      if (!pushableInput && candidateInput?.isDone()) {
        log.warn('sendMessage: discarding stale Pushable for session; will start fresh query', {
          sessionId,
          rawSessionId,
        });
        // Best-effort: clear so the next call hits the fresh path quickly.
        if (sessionByApp) sessionByApp.input = undefined;
        if (sessionByProvider) sessionByProvider.input = undefined;
      }

      if (pushableInput) {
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
        updateSessionStatus(activeKey, 'running');

        const statusEvent = {
          type: 'session.status',
          provider: 'claude',
          sessionId: rawSessionId,
          isProcessing: true,
          timestamp: Date.now(),
        };
        activeBroadcaster(statusEvent, rawSessionId);

        return {
          success: true,
          sessionId: rawSessionId,
          message: 'Message pushed to active session',
        };
      }

      const clientMessageId = crypto.randomUUID();
      const finalOptions = {
        ...options,
        appSessionId: rawSessionId,
        clientMessageId,
        senderType,
        senderIdentity,
      };
      queryClaudeSDK(message, finalOptions, minimalWriter).catch((err) =>
        log.error('query error', { err })
      );
      return { success: true, sessionId: rawSessionId, message: 'Message sent' };
    },

    getPendingRequest(requestId: string): PendingRequest | undefined {
      return pendingRequests.get(requestId);
    },

    setBroadcaster(b: Broadcaster): void {
      broadcaster = b;
    },
  };

  return orchestrator;
}
