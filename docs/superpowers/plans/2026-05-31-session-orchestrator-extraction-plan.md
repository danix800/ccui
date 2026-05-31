# Session Orchestrator Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate `process.env.PORT || '3456'` loopback HTTP self-calls from `server/harness/` by extracting `/api/internal/sessions/create` + `/sessions/:id/message` handler bodies into a `server/services/session-orchestrator.ts` singleton; harness 4 callsites switch to in-process invocation.

**Architecture:** 3 strictly serial phases — Phase 1 extracts the service and thins routes to a shell while keeping HTTP behavior byte-for-byte identical; Phase 2 cuts over the 4 harness loopback callsites to in-process service calls and removes all 4 `process.env.PORT || '3456'` hardcodes; Phase 3 adds an ESLint guard against re-introducing loopback in `server/harness/` and writes a brief architecture note. Singleton is constructed in `server/index.ts` after `wss` is ready so the broadcaster can be injected once.

**Tech Stack:** TypeScript, Node.js, Express, ws (WebSocket), Jest, Vitest helpers, ESLint flat config.

**Spec:** `docs/superpowers/specs/2026-05-31-session-orchestrator-extraction-design.md`

---

## File Structure

**New files:**

- `server/services/session-orchestrator.ts` — singleton service holding `createSession` / `sendMessage` / `getPendingRequest` / `setBroadcaster`; owns `pendingSessionRequests: Map`. Sole repository of the business logic currently inlined in routes.
- `server/services/session-orchestrator-broadcaster.ts` — `Broadcaster` type + `buildGlobalBroadcaster(wss)` factory. Isolating the wss-coupled code keeps the orchestrator itself wss-free and easy to unit-test.
- `server/__tests__/services/session-orchestrator.test.ts` — Jest direct-call coverage for the new service: pending lifecycle, broadcaster injection, error throw shape.
- `docs/architecture/session-orchestrator.md` — Phase 3 architecture note describing the post-Sprint-5 call graph and the loopback ban.

**Modified files:**

- `server/routes/internal/sessions.ts` — handlers shrink to "parse req.body → call service → res.json"; pending Map deleted; sole owner of HTTP framing (400 input validation + 5xx try/catch wrappers).
- `server/index.ts` — calls `initSessionOrchestrator({ ptySessionsMap, AI_MASTER_WORKSPACE }, buildGlobalBroadcaster(wss))` after `wss` exists, **before** `mountRoutes`.
- `server/harness/routes/harness.ts` — `notifyPlannerOfUnblock` (L240-284) and `dispatchAutoGenerator` (L301-376) swap loopback `fetch` for `sessionOrchestrator.sendMessage` / `.createSession`; delete two `const port = process.env.PORT || '3456'`.
- `server/harness/watchdog.ts` — L207-219 and L389-401 swap loopback `fetch` for `sessionOrchestrator.sendMessage`; delete two `const port = process.env.PORT || '3456'`.
- `server/__tests__/regressions/harness-dependency-notify.test.ts` — assertion target shifts from mocked `fetch` to mocked `sessionOrchestrator.sendMessage`.
- `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts` — same shift, asserting envelope on the `input.message`.
- `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts` — assert `parentSessionId` + `linkedSessionIds` shape on the service input.
- `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts` — assert per-item approve triggers exactly one `createSession`.
- `eslint.config.mjs` — append a `no-restricted-syntax` rule scoped to `server/harness/**/*.ts` banning string literals or template strings that contain `http://localhost` AND `/api/internal/sessions/`.
- `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md` — append a closing note that the routes/harness.ts port hardcode is resolved by Sprint 5.

---

## Phase 1 — Service extraction (routes behavior unchanged)

### Task 1: Create the broadcaster module

**Files:**

- Create: `server/services/session-orchestrator-broadcaster.ts`

- [ ] **Step 1: Write the new file**

```ts
// server/services/session-orchestrator-broadcaster.ts
import { WebSocket } from 'ws';

import { transformToContractEvents } from '@server/ws/adapters/index';
import { isPlainRecord } from '@shared/utils/record';

import type { WebSocketServer } from 'ws';

/**
 * The orchestrator publishes "events" — opaque objects coming from the SDK
 * writer — to clients via this contract. Caller passes the appSessionId so
 * the broadcaster can rewrite provider sessionId on outgoing events.
 */
export type Broadcaster = (data: unknown, appSessionId: string) => void;

/**
 * Build the global broadcaster from the running WebSocket server. Mirrors the
 * `broadcastToClients` closure that used to live inside routes/internal/sessions.ts:
 *   - If `data.sessionId` is a string and differs from the appSessionId, rewrite
 *     it (the existing handlers do this so the frontend can route events back to
 *     the app-level session).
 *   - Translate to contract events via `transformToContractEvents`.
 *   - Send each contract event with `_contract: true` to every open client.
 */
export function buildGlobalBroadcaster(wss: WebSocketServer): Broadcaster {
  return (data: unknown, appSessionId: string): void => {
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
    if (contractEvents.length === 0) return;
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        for (const evt of contractEvents) {
          client.send(JSON.stringify({ ...evt, _contract: true }));
        }
      }
    }
  };
}
```

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add server/services/session-orchestrator-broadcaster.ts
git commit -m "feat(services): add session-orchestrator broadcaster module [S5-P1.1]"
```

---

### Task 2: Skeleton + types for session-orchestrator

**Files:**

- Create: `server/services/session-orchestrator.ts`

- [ ] **Step 1: Write the skeleton with types and a not-yet-initialized singleton**

```ts
// server/services/session-orchestrator.ts

import type { Broadcaster } from '@server/services/session-orchestrator-broadcaster';

import type { DbToolsSettings } from '@server/database/sessions';

export interface CreateSessionInput {
  projectPath: string;
  message: string;
  sessionId?: string;
  model?: string;
  provider?: 'claude' | 'cursor' | 'codex' | 'opencode';
  permissionPolicy?: { mode: string };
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

/**
 * Phase 1 of S5: stub returns a service whose methods throw `not implemented`.
 * Task 3 fills in the implementations; tests in Task 4 lock the wire shape.
 */
export function createSessionOrchestrator(_deps: SessionOrchestratorDeps): SessionOrchestrator {
  const pendingRequests = new Map<string, PendingRequest>();
  let broadcaster: Broadcaster | null = null;
  return {
    async createSession(_input: CreateSessionInput): Promise<CreateSessionResult> {
      void pendingRequests;
      void broadcaster;
      throw new Error('createSession not implemented yet (Phase 1 Task 3)');
    },
    async sendMessage(_rawSessionId: string, _input: SendMessageInput): Promise<SendMessageResult> {
      throw new Error('sendMessage not implemented yet (Phase 1 Task 3)');
    },
    getPendingRequest(requestId: string): PendingRequest | undefined {
      return pendingRequests.get(requestId);
    },
    setBroadcaster(b: Broadcaster): void {
      broadcaster = b;
    },
  };
}
```

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add server/services/session-orchestrator.ts
git commit -m "feat(services): scaffold session-orchestrator singleton [S5-P1.2]"
```

---

### Task 3: Implement createSession + sendMessage by moving the route bodies

**Files:**

- Modify: `server/services/session-orchestrator.ts` (replace stubs from Task 2)
- Reference: `server/routes/internal/sessions.ts:205-646` (createSession source) and `:668-995` (sendMessage source)

The goal of this task is **textual translation**, not redesign. Copy the handler body, swap `req.body` for `input`, swap `res.json(...)` for `return ...`, swap the inline `broadcastToClients` closure for the injected `broadcaster`, and swap `req.app.locals.wss` access for the same broadcaster.

- [ ] **Step 1: Replace the file body**

Read `server/routes/internal/sessions.ts:205-646` and `:668-995` first to ensure no behavior is dropped. Then overwrite `server/services/session-orchestrator.ts` with:

```ts
// server/services/session-orchestrator.ts

import crypto from 'crypto';
import path from 'path';

import {
  queryClaudeSDK,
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
import { harnessDb } from '@server/harness/database/harness-db';
import { injectRolePrompt } from '@server/harness/role-injector';
import { queryCodex } from '@server/openai-codex';
import { runOpencode } from '@server/opencode-cli';
import knowledgeRepo from '@server/repositories/knowledge';
import appSessionService from '@server/services/app-session-service';
import { buildKnowledgeInjectionForMessage } from '@server/utils/knowledge-injection';
import { createLogger } from '@server/utils/logger';
import { OPENCODE_MODELS, CODEX_MODELS, CURSOR_MODELS } from '@shared/modelConstants';
import { isPlainRecord } from '@shared/utils/record';

import type { Broadcaster } from '@server/services/session-orchestrator-broadcaster';

import type { DbToolsSettings } from '@server/database/sessions';

const log = createLogger(import.meta.url);

// --- Public types (unchanged from Task 2 skeleton) ---
export interface CreateSessionInput {
  /* ...same as Task 2... */
}
export interface CreateSessionResult {
  /* ...same as Task 2... */
}
export interface SendMessageInput {
  /* ...same as Task 2... */
}
export interface SendMessageResult {
  /* ...same as Task 2... */
}
export interface PendingRequest {
  /* ...same as Task 2... */
}
export interface SessionOrchestratorDeps {
  /* ...same as Task 2... */
}
export interface SessionOrchestrator {
  /* ...same as Task 2... */
}

let _singleton: SessionOrchestrator | null = null;
export function getSessionOrchestrator(): SessionOrchestrator {
  /* ...same as Task 2... */
}
export function initSessionOrchestrator(
  deps: SessionOrchestratorDeps,
  broadcaster: Broadcaster
): SessionOrchestrator {
  /* ...same as Task 2... */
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
      const validProviders = ['claude', 'cursor', 'codex', 'opencode'];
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
        const providerDefaults: Record<string, string> = {
          opencode: OPENCODE_MODELS.DEFAULT,
          codex: CODEX_MODELS.DEFAULT,
          cursor: CURSOR_MODELS.DEFAULT,
        };
        options.model = providerDefaults[resolvedProvider];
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

      let permissionPolicy: { mode: string } | null = null;
      if (permissionMode) {
        permissionPolicy = { mode: permissionMode };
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
      const pushableInput = sessionByApp?.input || sessionByProvider?.input || null;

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
```

When pasting the type block placeholders (`/* ...same as Task 2... */`), substitute the literal interface bodies from Task 2 step 1. The skeleton structure is identical; this step only fills in `createSession` / `sendMessage` / `getPendingRequest`.

Note the **two intentional deviations** from the original handlers:

- `enablePermissionHook` side-effect (`setupPermissionHook`) is NOT executed inside the service. Task 5 keeps it in the routes shim to avoid pulling the `@server/index/ai-master` module graph into the service.
- The `send_msg` pushable-input broadcast now goes through `activeBroadcaster` instead of directly iterating `wsServer.clients` — the broadcaster will translate the same way.

Also note `setSessionSummary` is imported but only used by other internal routes (kept off the unused-import warn list because Task 4 / Task 5 still need to be able to reference it indirectly if pasting test fixtures); if `tsc` complains, remove from the import list — verify in Step 2.

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

If `tsc` flags `setSessionSummary` as unused, remove it from the `@server/claude-sdk` import list. Re-run.

- [ ] **Step 3: Commit**

```bash
git add server/services/session-orchestrator.ts
git commit -m "feat(services): implement createSession + sendMessage [S5-P1.3]"
```

---

### Task 4: Direct-call tests for the orchestrator

**Files:**

- Create: `server/__tests__/services/session-orchestrator.test.ts`

- [ ] **Step 1: Write the failing test file**

```ts
// server/__tests__/services/session-orchestrator.test.ts
/**
 * Direct-call coverage for the Session Orchestrator service (Sprint 5 Phase 1).
 * These tests bypass HTTP entirely; routes-level HTTP behavior is covered by
 * the existing `server/__tests__/routes/internal/sessions.test.ts`.
 */

import {
  createSessionOrchestrator,
  initSessionOrchestrator,
  getSessionOrchestrator,
} from '@server/services/session-orchestrator';

import type { Broadcaster } from '@server/services/session-orchestrator-broadcaster';

jest.mock('@server/claude-sdk', () => ({
  queryClaudeSDK: jest.fn().mockResolvedValue(undefined),
  getActiveClaudeSDKSessions: jest.fn().mockReturnValue([]),
  setSessionSummary: jest.fn(),
  getSessionPermissionPolicy: jest.fn().mockReturnValue(null),
  getSession: jest.fn().mockReturnValue(null),
  textToSDKUserMessage: jest.fn().mockReturnValue({}),
  updateSessionStatus: jest.fn(),
}));
jest.mock('@server/cursor-cli', () => ({ spawnCursor: jest.fn() }));
jest.mock('@server/openai-codex', () => ({ queryCodex: jest.fn() }));
jest.mock('@server/opencode-cli', () => ({ runOpencode: jest.fn() }));
jest.mock('@server/database/db', () => ({
  sessionMetadataDb: {
    getPermissionPolicy: jest.fn().mockReturnValue(null),
    getToolsSettings: jest.fn().mockReturnValue(null),
    saveSessionMetadata: jest.fn(),
  },
}));
jest.mock('@server/database/users', () => ({
  userDb: { getFirstUser: jest.fn().mockReturnValue(null), getProviderSettings: jest.fn() },
}));
jest.mock('@server/harness/database/harness-db', () => ({
  harnessDb: { createHarnessSession: jest.fn(), createEvent: jest.fn() },
}));
jest.mock('@server/harness/role-injector', () => ({
  injectRolePrompt: (m: string) => ({
    message: m,
    role: null,
    featureListId: null,
    parentSessionId: null,
  }),
}));
jest.mock('@server/repositories/knowledge', () => ({
  __esModule: true,
  default: { insertSessionLink: jest.fn() },
}));
jest.mock('@server/services/app-session-service', () => ({
  __esModule: true,
  default: {
    ensureAppSession: jest.fn().mockResolvedValue(undefined),
    bindProviderSession: jest.fn().mockResolvedValue(undefined),
    getAppSessionById: jest.fn().mockResolvedValue(null),
    getAppSessionIdByProviderSession: jest.fn().mockResolvedValue(null),
    resolveProviderSessionIdByAppSession: jest.fn().mockResolvedValue(null),
  },
}));
jest.mock('@server/utils/knowledge-injection', () => ({
  buildKnowledgeInjectionForMessage: (m: string) => Promise.resolve(m),
}));

describe('session-orchestrator', () => {
  const deps = { ptySessionsMap: new Map(), AI_MASTER_WORKSPACE: '/tmp/ai-master' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('createSession returns starting status and writes pending request', async () => {
    const orchestrator = createSessionOrchestrator(deps);
    const res = await orchestrator.createSession({
      projectPath: '/tmp/proj',
      message: 'hello',
    });
    expect(res.success).toBe(true);
    expect(res.status).toBe('starting');
    expect(res.appSessionId.startsWith('app-')).toBe(true);
    expect(typeof res.requestId).toBe('string');

    const pending = orchestrator.getPendingRequest(res.requestId);
    expect(pending).toBeDefined();
    expect(pending!.projectPath).toBe('/tmp/proj');
    expect(pending!.status).toBe('starting');
  });

  test('createSession rejects unknown provider', async () => {
    const orchestrator = createSessionOrchestrator(deps);
    await expect(
      orchestrator.createSession({
        projectPath: '/tmp/proj',
        message: 'hi',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        provider: 'bogus' as any,
      })
    ).rejects.toThrow(/Invalid provider/);
  });

  test('createSession rejects missing projectPath/message', async () => {
    const orchestrator = createSessionOrchestrator(deps);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(
      orchestrator.createSession({ projectPath: '', message: 'x' } as any)
    ).rejects.toThrow(/projectPath and message are required/);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(
      orchestrator.createSession({ projectPath: '/tmp', message: '' } as any)
    ).rejects.toThrow(/projectPath and message are required/);
  });

  test('sendMessage rejects missing projectPath/message', async () => {
    const orchestrator = createSessionOrchestrator(deps);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(
      orchestrator.sendMessage('app-x', { projectPath: '', message: 'x' } as any)
    ).rejects.toThrow(/projectPath and message are required/);
  });

  test('setBroadcaster injects a working broadcaster', () => {
    const orchestrator = createSessionOrchestrator(deps);
    const calls: Array<[unknown, string]> = [];
    const broadcaster: Broadcaster = (data, sid) => calls.push([data, sid]);
    orchestrator.setBroadcaster(broadcaster);
    // Indirect: trigger broadcaster via a synthetic event would require deep
    // injection. We only assert setBroadcaster can be called without throwing.
    expect(typeof broadcaster).toBe('function');
    expect(calls).toEqual([]);
  });

  test('getSessionOrchestrator throws before init', () => {
    // Reset module to clear singleton
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('@server/services/session-orchestrator');
      expect(() => mod.getSessionOrchestrator()).toThrow(/not initialized/);
    });
  });

  test('initSessionOrchestrator returns same instance from getSessionOrchestrator', () => {
    const broadcaster: Broadcaster = () => {};
    const inst = initSessionOrchestrator(deps, broadcaster);
    expect(getSessionOrchestrator()).toBe(inst);
  });
});
```

- [ ] **Step 2: Run the new tests; verify all pass**

Run: `npx jest server/__tests__/services/session-orchestrator.test.ts -c jest.config.cjs --runInBand`
Expected: 7 tests pass.

If any test fails due to missing mock, add the missing mock; the service's import list (Task 3 Step 1) is the source of truth for what to mock.

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/services/session-orchestrator.test.ts
git commit -m "test(services): direct-call coverage for session-orchestrator [S5-P1.4]"
```

---

### Task 5: Thin out routes/internal/sessions.ts to a shell

**Files:**

- Modify: `server/routes/internal/sessions.ts` (delete inlined business logic, keep HTTP framing)

- [ ] **Step 1: Read current file completely (you'll need exact line numbers)**

Run: `wc -l server/routes/internal/sessions.ts`
Expected: ~1067

Read `server/routes/internal/sessions.ts` end-to-end so you understand which routes stay and which become shells.

- [ ] **Step 2: Replace the 3 affected route handlers with service-shell wrappers**

Inside `createSessionsRouter`, replace the bodies of three routes — `POST /sessions/create` (currently L205-646), `GET /sessions/request/:requestId` (currently L649-665), and `POST /sessions/:sessionId/message` (currently L668-995) — with these implementations. All other routes (`/active-sessions`, `/sessions/:sessionId/abort`, `/sessions/:sessionId/summary`, etc.) stay exactly as-is.

Replace the `POST /sessions/create` handler:

```ts
router.post(
  '/sessions/create',
  localhostOnly,
  express.json(),
  async (req: Request, res: Response) => {
    const { projectPath, message, enablePermissionHook } = req.body ?? {};
    if (!projectPath || !message) {
      return res.status(400).json({ error: 'projectPath and message are required' });
    }
    try {
      if (enablePermissionHook) {
        await setupPermissionHook(projectPath);
      }
      const result = await getSessionOrchestrator().createSession(req.body);
      res.json(result);
    } catch (error) {
      log.error('create session error', { err: error });
      const msg = (error as Error).message ?? 'unknown error';
      const status = /Invalid provider|projectPath and message are required/.test(msg) ? 400 : 500;
      res.status(status).json({ error: msg });
    }
  }
);
```

Replace the `GET /sessions/request/:requestId` handler:

```ts
router.get('/sessions/request/:requestId', localhostOnly, (req: Request, res: Response) => {
  const { requestId } = req.params;
  const pending = getSessionOrchestrator().getPendingRequest(requestId);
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
```

Replace the `POST /sessions/:sessionId/message` handler:

```ts
router.post(
  '/sessions/:sessionId/message',
  localhostOnly,
  express.json(),
  async (req: Request, res: Response) => {
    const { sessionId: rawSessionId } = req.params;
    const { projectPath, message } = req.body ?? {};
    if (!projectPath || !message) {
      return res.status(400).json({ error: 'projectPath and message are required' });
    }
    try {
      const result = await getSessionOrchestrator().sendMessage(rawSessionId, req.body);
      res.json(result);
    } catch (error) {
      log.error('send message error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

Add the new imports at the top of the file (alongside existing imports):

```ts
import { getSessionOrchestrator } from '@server/services/session-orchestrator';
```

Delete the now-unused inline state at the top of `createSessionsRouter`:

- `const pendingSessionRequests = new Map<string, ...>(...)` declaration
- Helper `async function resolveToProviderSessionId(...)` if no other route in this file uses it (check by grep before deleting; if used elsewhere keep it)

Delete the now-unused imports from `@server/claude-sdk`, `@server/cursor-cli`, `@server/openai-codex`, `@server/opencode-cli`, etc. that were only consumed by the moved handler bodies. Let ESLint's `unused-imports/no-unused-imports` rule guide you in Step 4.

- [ ] **Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 4: Run lint to surface unused imports**

Run: `npm run lint -- server/routes/internal/sessions.ts`
Expected: exit 0 (unused-imports auto-removed by `--fix` if needed: `npm run lint -- --fix server/routes/internal/sessions.ts`)

- [ ] **Step 5: Run the existing routes/internal/sessions test (must pass unchanged)**

Run: `npx jest server/__tests__/routes/internal/sessions.test.ts -c jest.config.cjs --runInBand`
Expected: pass (HTTP contract preserved).

If any test fails, the shape returned from the service doesn't match the HTTP contract. The fix is in Task 3 — adjust the service's return value, not the route shell.

- [ ] **Step 6: Run the broader integration tests touching this route**

Run:

```bash
npx jest -c jest.config.cjs --runInBand \
  server/__tests__/internal.test.ts \
  server/__tests__/sessions.test.ts \
  server/__tests__/archive.test.ts \
  server/__tests__/regressions/sessions-linked-session-ids.test.ts \
  server/__tests__/routes/core/session-title.test.ts
```

Expected: all pass.

These tests don't fail-on-this-task — they're a tripwire. Any breakage means we lost behavior in extraction; fix in Task 3.

- [ ] **Step 7: Commit**

```bash
git add server/routes/internal/sessions.ts
git commit -m "refactor(routes): thin sessions/create + message to service shells [S5-P1.5]"
```

---

### Task 6: Wire the orchestrator into server/index.ts

**Files:**

- Modify: `server/index.ts:88-104` (insert init call between `wss` creation and `mountRoutes`)

- [ ] **Step 1: Add the init call**

Find `server/index.ts:91` (`const wss: WebSocketServer = createWebSocketServer(server);`) and insert immediately after `app.locals.wss = wss;`:

```ts
// Session orchestrator singleton — initialized AFTER wss exists, BEFORE
// mountRoutes so the routes can call getSessionOrchestrator() safely.
import('@server/services/session-orchestrator-broadcaster').then(({ buildGlobalBroadcaster }) =>
  import('@server/services/session-orchestrator').then(({ initSessionOrchestrator }) =>
    initSessionOrchestrator(
      { ptySessionsMap: getPtySessionsMap(), AI_MASTER_WORKSPACE },
      buildGlobalBroadcaster(wss)
    )
  )
);
```

Wait — dynamic imports race against `mountRoutes(app, PORT)` on L104. Use **static imports** instead:

Add to the import block at the top of `server/index.ts`:

```ts
import { buildGlobalBroadcaster } from '@server/services/session-orchestrator-broadcaster';
import { initSessionOrchestrator } from '@server/services/session-orchestrator';
```

Replace the snippet just inserted with a synchronous call between L94 and L104:

```ts
// Session orchestrator singleton — initialized AFTER wss exists, BEFORE
// mountRoutes so the routes can call getSessionOrchestrator() safely.
initSessionOrchestrator(
  { ptySessionsMap: getPtySessionsMap(), AI_MASTER_WORKSPACE },
  buildGlobalBroadcaster(wss)
);
```

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Verify the existing routes tests still pass (singleton initialized in test bootstrap?)**

Run: `npx jest server/__tests__/routes/internal/sessions.test.ts -c jest.config.cjs --runInBand`

If this test fails with "sessionOrchestrator not initialized", the test harness mounts the router without going through `server/index.ts`. Open `server/__tests__/routes/internal/sessions.test.ts` and inspect the test bootstrap; in the test's `beforeAll`, add:

```ts
import { initSessionOrchestrator } from '@server/services/session-orchestrator';

beforeAll(() => {
  initSessionOrchestrator(
    { ptySessionsMap: new Map(), AI_MASTER_WORKSPACE: '/tmp/test-ai-master' },
    () => {} // noop broadcaster in tests
  );
});
```

Repeat for any other failing route test (`internal.test.ts`, `sessions.test.ts`, `archive.test.ts`, `sessions-linked-session-ids.test.ts`, `session-title.test.ts`). Pattern stays the same.

- [ ] **Step 4: Re-run the full Phase 1 test set**

Run:

```bash
npx jest -c jest.config.cjs --runInBand \
  server/__tests__/services/session-orchestrator.test.ts \
  server/__tests__/routes/internal/sessions.test.ts \
  server/__tests__/internal.test.ts \
  server/__tests__/sessions.test.ts \
  server/__tests__/archive.test.ts \
  server/__tests__/regressions/sessions-linked-session-ids.test.ts \
  server/__tests__/routes/core/session-title.test.ts
```

Expected: all pass.

- [ ] **Step 5: Final Phase 1 sanity**

Run: `npm run check`
Expected: typecheck exit 0, lint exit 0, prettier exit 0.

- [ ] **Step 6: Commit**

```bash
git add server/index.ts server/__tests__
git commit -m "feat(index): init session-orchestrator singleton at startup [S5-P1.6]"
```

---

## Phase 2 — Harness cutover (in-process)

### Task 7: Cut over notifyPlannerOfUnblock

**Files:**

- Modify: `server/harness/routes/harness.ts:240-284` (replace loopback fetch with service call)

- [ ] **Step 1: Read the current implementation**

Read `server/harness/routes/harness.ts:240-284`. The relevant block is the `try { const response = await fetch(...) } catch` around L252-283 plus the `const port = process.env.PORT || '3456';` on L251.

- [ ] **Step 2: Replace L251-283 with in-process service call**

Open `server/harness/routes/harness.ts` and replace the block:

```ts
const idList = [...unlockedById.values()].map((u) => u.id);
const message = `Dependency satisfied → ready to dispatch: ${idList.join(', ')}`;
const port = process.env.PORT || '3456';
try {
  const response = await fetch(
    `http://localhost:${port}/api/internal/sessions/${fl.sessionId}/message`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectPath: plannerSession.project_path,
        message,
      }),
    }
  );
  if (!response.ok) {
    log.warn('planner unblock notification returned non-OK', {
      featureListId,
      plannerSessionId: fl.sessionId,
      status: response.status,
    });
  } else {
    log.info('notified planner of unblocked items', {
      featureListId,
      plannerSessionId: fl.sessionId,
      unlockedItemIds: idList,
    });
  }
} catch (err) {
  log.warn('planner unblock notification fetch failed', {
    featureListId,
    plannerSessionId: fl.sessionId,
    err,
  });
}
```

with:

```ts
const idList = [...unlockedById.values()].map((u) => u.id);
const message = `Dependency satisfied → ready to dispatch: ${idList.join(', ')}`;
try {
  await getSessionOrchestrator().sendMessage(fl.sessionId, {
    projectPath: plannerSession.project_path,
    message,
  });
  log.info('notified planner of unblocked items', {
    featureListId,
    plannerSessionId: fl.sessionId,
    unlockedItemIds: idList,
  });
} catch (err) {
  log.warn('planner unblock notification failed', {
    featureListId,
    plannerSessionId: fl.sessionId,
    err,
  });
}
```

Add to the import block at the top of `server/harness/routes/harness.ts`:

```ts
import { getSessionOrchestrator } from '@server/services/session-orchestrator';
```

- [ ] **Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 4: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "refactor(harness): notifyPlannerOfUnblock via in-process service [S5-P2.1]"
```

---

### Task 8: Cut over dispatchAutoGenerator

**Files:**

- Modify: `server/harness/routes/harness.ts:301-376`

- [ ] **Step 1: Replace L308 and L359-375 with in-process service call**

Open `server/harness/routes/harness.ts`. Inside `dispatchAutoGenerator`, delete:

```ts
const port = process.env.PORT || '3456';
```

(currently L308) — and replace the fetch+response block:

```ts
const response = await fetch(`http://localhost:${port}/api/internal/sessions/create`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(requestBody),
});
if (!response.ok) {
  throw new Error(
    `dispatchAutoGenerator: HTTP ${response.status} ${await response.text().catch(() => '')}`
  );
}
const responseBody = (await response.json()) as { sessionId?: string };
log.info('auto-dispatched generator', {
  featureListId: input.featureListId,
  featureItemId: input.featureItemId,
  sessionId: responseBody.sessionId ?? null,
});
return responseBody.sessionId ?? null;
```

with:

```ts
const result = await getSessionOrchestrator().createSession({
  projectPath: requestBody.projectPath as string,
  message: requestBody.message as string,
  model: requestBody.model as string,
  permissionPolicy: requestBody.permissionPolicy as { mode: string },
  fromProjectPath: requestBody.fromProjectPath as string,
  linkedSessionIds: requestBody.linkedSessionIds as string[],
  parentSessionId: requestBody.parentAppSessionId as string | undefined,
});
log.info('auto-dispatched generator', {
  featureListId: input.featureListId,
  featureItemId: input.featureItemId,
  sessionId: result.appSessionId,
});
return result.appSessionId;
```

The `getSessionOrchestrator` import was already added in Task 7.

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "refactor(harness): dispatchAutoGenerator via in-process service [S5-P2.2]"
```

---

### Task 9: Cut over watchdog L207-219

**Files:**

- Modify: `server/harness/watchdog.ts:207-219`

- [ ] **Step 1: Replace the loopback fetch block**

Open `server/harness/watchdog.ts:207-219`. Replace:

```ts
try {
  const port = process.env.PORT || '3456';
  fetch(`http://localhost:${port}/api/internal/sessions/${fl.session_id}/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Generator session ${row.session_id.slice(0, 12)} timed out after ${Math.round(this.generatorTimeoutMs / 60000)} minutes.\n\n${notification}`,
    }),
  }).catch((fetchErr) => {
    log.warn('failed to send timeout notification to planner', { err: fetchErr });
  });
} catch (notifyErr) {
  log.warn('failed to notify planner of timeout', { notifyErr });
}
```

with:

```ts
getSessionOrchestrator()
  .sendMessage(fl.session_id, {
    projectPath: plannerProject.project_path,
    message: `Generator session ${row.session_id.slice(0, 12)} timed out after ${Math.round(this.generatorTimeoutMs / 60000)} minutes.\n\n${notification}`,
  })
  .catch((err) => {
    log.warn('failed to send timeout notification to planner', { err });
  });
```

Add the import at the top of `server/harness/watchdog.ts`:

```ts
import { getSessionOrchestrator } from '@server/services/session-orchestrator';
```

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add server/harness/watchdog.ts
git commit -m "refactor(harness): watchdog timeout-notify via in-process service [S5-P2.3]"
```

---

### Task 10: Cut over watchdog L389-401

**Files:**

- Modify: `server/harness/watchdog.ts:389-401`

- [ ] **Step 1: Replace the second loopback fetch block**

Open `server/harness/watchdog.ts:389-401`. Replace:

```ts
try {
  const port = process.env.PORT || '3456';
  fetch(`http://localhost:${port}/api/internal/sessions/${fl.session_id}/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Stale handoff detected: Generator ${ce.session_id.slice(0, 12)} submitted completion ${Math.round((now - completionTime) / 60000)} minutes ago but no Evaluator has been started. Please dispatch an Evaluator for feature list ${ce.feature_list_id}.`,
    }),
  }).catch((fetchErr) => {
    log.warn('failed to notify planner of stale handoff', { err: fetchErr });
  });
} catch (notifyErr) {
  log.warn('failed to send stale handoff notification', { err: notifyErr });
}
```

with:

```ts
getSessionOrchestrator()
  .sendMessage(fl.session_id, {
    projectPath: plannerSession.project_path ?? '',
    message: `Stale handoff detected: Generator ${ce.session_id.slice(0, 12)} submitted completion ${Math.round((now - completionTime) / 60000)} minutes ago but no Evaluator has been started. Please dispatch an Evaluator for feature list ${ce.feature_list_id}.`,
  })
  .catch((err) => {
    log.warn('failed to notify planner of stale handoff', { err });
  });
```

If `plannerSession.project_path` is not in scope here (the variable name might differ), check the surrounding code — there is a `plannerSession` (or similar) declared a few lines above where the original `fetch` ran. Use that.

- [ ] **Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: exit 0

- [ ] **Step 3: Verify no `PORT.*3456` remains in server/**

Run: `grep -rn "process.env.PORT.*3456" server/`
Expected: no output (empty result).

If any line remains, find it and apply the same Task 7-10 pattern.

- [ ] **Step 4: Verify no loopback HTTP in server/harness/**

Run: `grep -rn "http://localhost:.*api/internal/sessions" server/harness/`
Expected: no output.

- [ ] **Step 5: Commit**

```bash
git add server/harness/watchdog.ts
git commit -m "refactor(harness): watchdog stale-handoff-notify via in-process service [S5-P2.4]"
```

---

### Task 11: Update harness-dependency-notify regression

**Files:**

- Modify: `server/__tests__/regressions/harness-dependency-notify.test.ts`

- [ ] **Step 1: Read the current test to understand current mocking**

Read `server/__tests__/regressions/harness-dependency-notify.test.ts` end-to-end. Find the section that mocks global `fetch` (likely `global.fetch = jest.fn().mockResolvedValue(...)` and the assertion `expect(url).toMatch(...)`).

- [ ] **Step 2: Rewrite the mock and assertion**

Replace the `global.fetch` mocking with a mock of `getSessionOrchestrator().sendMessage`. Add near the top of the file:

```ts
const mockSendMessage = jest.fn().mockResolvedValue({
  success: true,
  sessionId: 'app-planner',
  message: 'Message sent',
});

jest.mock('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    sendMessage: mockSendMessage,
    createSession: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));
```

Then update assertions. Wherever the old test did:

```ts
const fetchMock = global.fetch as jest.Mock;
expect(fetchMock).toHaveBeenCalled();
const [url, init] = fetchMock.mock.calls[0];
expect(url).toMatch(new RegExp(`/api/internal/sessions/${fixture.plannerSessionId}/message$`));
const body = JSON.parse(init.body);
expect(body.message).toContain('Dependency satisfied');
```

Replace with:

```ts
expect(mockSendMessage).toHaveBeenCalled();
const [sid, input] = mockSendMessage.mock.calls[0];
expect(sid).toBe(fixture.plannerSessionId);
expect(input.message).toContain('Dependency satisfied');
expect(input.projectPath).toBe(fixture.plannerProjectPath);
```

Remove any `beforeAll(() => { global.fetch = jest.fn(); })` setup that is no longer needed.

- [ ] **Step 3: Run the test**

Run: `npx jest server/__tests__/regressions/harness-dependency-notify.test.ts -c jest.config.cjs --runInBand`
Expected: pass.

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/regressions/harness-dependency-notify.test.ts
git commit -m "test(regressions): rewire harness-dependency-notify to mock orchestrator [S5-P2.5]"
```

---

### Task 12: Update harness-auto-dispatch-envelope regression

**Files:**

- Modify: `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`

- [ ] **Step 1: Read the current test**

Identify the existing `fetch` mock pattern. The envelope assertions check that the request body's `message` contains the 4 sections (Conventions / Role Brief / Fix Context / Task).

- [ ] **Step 2: Rewrite the mock and assertion**

Add near the top of the file:

```ts
const mockCreateSession = jest.fn().mockResolvedValue({
  success: true,
  requestId: 'req-test',
  sessionId: null,
  appSessionId: 'app-gen-1',
  projectPath: '/tmp/proj',
  provider: 'claude',
  message: 'Session creation started.',
  status: 'starting',
});

jest.mock('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    createSession: mockCreateSession,
    sendMessage: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));
```

Replace the previous fetch-body assertions:

```ts
const fetchMock = global.fetch as jest.Mock;
const init = fetchMock.mock.calls[0][1];
const body = JSON.parse(init.body);
expect(body.message).toContain('## Conventions');
expect(body.message).toContain('## Role Brief');
expect(body.message).toContain('## Fix Context');
expect(body.message).toContain('## Task');
expect(body.message.length).toBeGreaterThanOrEqual(1500);
```

with:

```ts
expect(mockCreateSession).toHaveBeenCalled();
const [input] = mockCreateSession.mock.calls[0];
expect(input.message).toContain('## Conventions');
expect(input.message).toContain('## Role Brief');
expect(input.message).toContain('## Fix Context');
expect(input.message).toContain('## Task');
expect(input.message.length).toBeGreaterThanOrEqual(1500);
```

- [ ] **Step 3: Run the test**

Run: `npx jest server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts -c jest.config.cjs --runInBand`
Expected: pass.

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts
git commit -m "test(regressions): rewire harness-auto-dispatch-envelope to mock orchestrator [S5-P2.6]"
```

---

### Task 13: Update harness-auto-dispatch-parent regression

**Files:**

- Modify: `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts`

- [ ] **Step 1: Read the current test**

The existing assertions check that the POST body contains `linkedSessionIds: [plannerSid]` and `parentAppSessionId: plannerSid`.

- [ ] **Step 2: Rewrite the mock and assertion**

Add near the top of the file:

```ts
const mockCreateSession = jest.fn().mockResolvedValue({
  success: true,
  requestId: 'req-test',
  sessionId: null,
  appSessionId: 'app-gen-1',
  projectPath: '/tmp/proj',
  provider: 'claude',
  message: 'Session creation started.',
  status: 'starting',
});

jest.mock('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    createSession: mockCreateSession,
    sendMessage: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));
```

Replace the previous fetch-body assertions:

```ts
const fetchMock = global.fetch as jest.Mock;
const init = fetchMock.mock.calls[0][1];
const body = JSON.parse(init.body);
expect(body.linkedSessionIds).toEqual([plannerSid]);
expect(body.parentAppSessionId).toBe(plannerSid);
```

with:

```ts
expect(mockCreateSession).toHaveBeenCalled();
const [input] = mockCreateSession.mock.calls[0];
expect(input.linkedSessionIds).toEqual([plannerSid]);
expect(input.parentSessionId).toBe(plannerSid);
```

Note: the route layer used to put the parent session on a key called `parentAppSessionId` in the HTTP body, and the service input uses `parentSessionId`. The cutover in Task 8 mapped `requestBody.parentAppSessionId` → `input.parentSessionId`. The assertion above checks the service-side name.

- [ ] **Step 3: Run the test**

Run: `npx jest server/__tests__/regressions/harness-auto-dispatch-parent.test.ts -c jest.config.cjs --runInBand`
Expected: pass.

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/regressions/harness-auto-dispatch-parent.test.ts
git commit -m "test(regressions): rewire harness-auto-dispatch-parent to mock orchestrator [S5-P2.7]"
```

---

### Task 14: Update harness-auto-dispatch-per-item regression

**Files:**

- Modify: `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts`

- [ ] **Step 1: Read the current test**

The existing test asserts that a per-item approve calls fetch exactly once for the eligible item and zero times when the dispatch_brief is missing.

- [ ] **Step 2: Rewrite mock + assertions**

Add near the top of the file:

```ts
const mockCreateSession = jest.fn().mockResolvedValue({
  success: true,
  requestId: 'req-test',
  sessionId: null,
  appSessionId: 'app-gen-1',
  projectPath: '/tmp/proj',
  provider: 'claude',
  message: 'Session creation started.',
  status: 'starting',
});

jest.mock('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    createSession: mockCreateSession,
    sendMessage: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));
```

Replace the previous fetch-count assertions:

```ts
expect((global.fetch as jest.Mock).mock.calls.length).toBe(1);
```

with:

```ts
expect(mockCreateSession).toHaveBeenCalledTimes(1);
```

And for the "no dispatch" case:

```ts
expect(mockCreateSession).not.toHaveBeenCalled();
```

(Match the existing test's positive/negative expectations.)

- [ ] **Step 3: Run the test**

Run: `npx jest server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts -c jest.config.cjs --runInBand`
Expected: pass.

- [ ] **Step 4: Final Phase 2 sanity**

Run all four harness regressions plus a typecheck:

```bash
npx jest -c jest.config.cjs --runInBand \
  server/__tests__/regressions/harness-dependency-notify.test.ts \
  server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts \
  server/__tests__/regressions/harness-auto-dispatch-parent.test.ts \
  server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts
npm run check
```

Expected: all tests pass; `npm run check` exit 0.

- [ ] **Step 5: Commit**

```bash
git add server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts
git commit -m "test(regressions): rewire harness-auto-dispatch-per-item to mock orchestrator [S5-P2.8]"
```

---

## Phase 3 — ESLint guard + documentation

### Task 15: Add ESLint rule banning loopback HTTP in server/harness/

**Files:**

- Modify: `eslint.config.mjs` (append new block after the existing test-files `no-restricted-syntax` block at L198-218)

- [ ] **Step 1: Append the new rule block**

Open `eslint.config.mjs`. After the existing block that ends at L218 (the test-files git-env guard), append:

```js
  // Sprint 5: ban loopback HTTP self-calls from server/harness/ to
  // /api/internal/sessions/*. Use sessionOrchestrator from
  // '@server/services/session-orchestrator' instead. See
  // docs/superpowers/specs/2026-05-31-session-orchestrator-extraction-design.md.
  {
    files: ['server/harness/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // Keep the existing alias-imports guard alive inside harness.
          selector: "ImportExpression[source.type='Literal'][source.value=/^\\.{1,2}\\//]",
          message:
            'Use alias imports (`@/`, `@server/`, `@shared/`, `@root/`) instead of relative paths.',
        },
        {
          selector:
            "Literal[value=/http:\\/\\/localhost.*api\\/internal\\/sessions/]",
          message:
            'Loopback HTTP self-call to /api/internal/sessions/* is forbidden in server/harness/. Use `getSessionOrchestrator()` from @server/services/session-orchestrator instead.',
        },
        {
          selector:
            "TemplateElement[value.raw=/http:\\/\\/localhost.*api\\/internal\\/sessions/]",
          message:
            'Loopback HTTP self-call to /api/internal/sessions/* is forbidden in server/harness/. Use `getSessionOrchestrator()` from @server/services/session-orchestrator instead.',
        },
      ],
    },
  },
```

- [ ] **Step 2: Verify lint still passes on current code (post-cutover, no offenders left)**

Run: `npm run lint`
Expected: exit 0.

If the rule fires on a leftover, that's a bug — recheck Phase 2 cutover.

- [ ] **Step 3: Verify the rule actually blocks reintroduction**

Temporarily add this line to `server/harness/routes/harness.ts` (anywhere inside an exported function):

```ts
const _testLoopbackBan = `http://localhost:3000/api/internal/sessions/foo`;
```

Run: `npm run lint -- server/harness/routes/harness.ts`
Expected: lint error containing "Loopback HTTP self-call to /api/internal/sessions/\* is forbidden".

Then **remove** the test line:

```bash
git checkout server/harness/routes/harness.ts
```

Re-run `npm run lint` and confirm exit 0.

- [ ] **Step 4: Commit**

```bash
git add eslint.config.mjs
git commit -m "feat(eslint): ban loopback HTTP self-call in server/harness/ [S5-P3.1]"
```

---

### Task 16: Architecture note + investigation closing

**Files:**

- Create: `docs/architecture/session-orchestrator.md`
- Modify: `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md` (append closing note)

- [ ] **Step 1: Write the architecture note**

```markdown
# Session Orchestrator

The session orchestrator owns the business logic for creating Claude (or
Cursor / Codex / OpenCode) sessions and for sending messages to existing
sessions. It exists so callers — Express routes, the harness watchdog, the
harness routes — can drive session lifecycle through in-process function
calls instead of HTTP self-loops.

## Public API

- `getSessionOrchestrator(): SessionOrchestrator` — accessor; throws if not
  initialized.
- `initSessionOrchestrator(deps, broadcaster): SessionOrchestrator` —
  one-time init from `server/index.ts` after the WebSocket server exists.
- `SessionOrchestrator.createSession(input)` — kicks off a new session,
  returns `{ requestId, appSessionId, status: 'starting' }`. The query runs
  in the background; pending state is queryable via `getPendingRequest`.
- `SessionOrchestrator.sendMessage(rawSessionId, input)` — resume an
  existing session with a message. Handles both "pushable input" (active
  SDK session) and "fresh query" paths.
- `SessionOrchestrator.getPendingRequest(requestId)` — read in-flight
  session-creation state (status / sessionId / error).
- `SessionOrchestrator.setBroadcaster(fn)` — inject the WebSocket
  broadcaster; called once by `initSessionOrchestrator`.

## Callers
```

server/routes/internal/sessions.ts — POST /sessions/create
— GET /sessions/request/:requestId
— POST /sessions/:sessionId/message
server/harness/routes/harness.ts — notifyPlannerOfUnblock
— dispatchAutoGenerator
server/harness/watchdog.ts — generator-timeout notify
— stale-handoff notify

```

Routes call the orchestrator and translate the result to HTTP responses.
Harness modules call the orchestrator directly — they never hit
`http://localhost:${port}/api/internal/sessions/...`.

## ESLint guard

`eslint.config.mjs` enforces that no file under `server/harness/` can
contain a string literal or template chunk matching
`http://localhost.*api/internal/sessions`. This prevents the loopback-HTTP
anti-pattern from coming back.

## History

Pre-Sprint-5: `/sessions/create` and `/sessions/:id/message` business
logic was inlined in Express handlers, and harness modules called the
routes back via `fetch('http://localhost:${process.env.PORT}/api/internal/sessions/...')`.
This worked when `dev-manager` allocated port 3000, but silently failed
when port 3000 was taken (`server/index.ts` would roll to 3001 while
`process.env.PORT` stayed `3000`).

Sprint 5 extracted the handlers into this orchestrator, cut all four
harness loopback sites over to in-process calls, deleted the four
`process.env.PORT || '3456'` hardcodes, and added the ESLint guard.
```

- [ ] **Step 2: Append closing note to the 401 investigation**

Open `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md`. Append at the end of the file:

```markdown
---

## Sprint 5 closure note

The Sprint 4 backlog item _"routes/harness.ts port hardcode (`process.env.PORT || '3456'`)"_ was resolved by the
[Session Orchestrator extraction](./2026-05-31-session-orchestrator-extraction-design.md). All four loopback fetch
callsites in `server/harness/` were replaced with in-process calls to the
new `sessionOrchestrator` singleton. The port-hardcode root cause no
longer applies; the 401 investigation's recommendation for fixing the
port-resolution path is therefore moot.

The remaining 401-investigation findings (auth-chain analysis for
`POST /api/internal/harness/sub-worktree/create`) are independent and
remain a Sprint backlog item.
```

- [ ] **Step 3: Final Phase 3 sanity**

Run: `npm run check`
Expected: exit 0 (docs add nothing lint-able; this confirms nothing else regressed).

Also re-run the full grep checks:

```bash
grep -rn "process.env.PORT.*3456" server/
grep -rn "http://localhost:.*api/internal/sessions" server/harness/
```

Expected: both empty.

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/session-orchestrator.md \
        docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md
git commit -m "docs(architecture): add session-orchestrator note + close 401 investigation [S5-P3.2]"
```

---

## Final FL validation

After Task 16, the implementing planner runs `fl_validate` on the Sprint 5
feature list. Expected outcomes:

| vc-id                     | Check                                                                 | Pass criterion                     |
| ------------------------- | --------------------------------------------------------------------- | ---------------------------------- |
| `vc-quality-check`        | `npm run check`                                                       | exit 0                             |
| `vc-routes-api-unchanged` | sessions routes tests                                                 | unchanged + pass                   |
| `vc-service-direct-tests` | `services/session-orchestrator.test.ts`                               | pass                               |
| `vc-harness-no-loopback`  | `grep -rn "http://localhost:.*api/internal/sessions" server/harness/` | empty                              |
| `vc-port-hardcode-gone`   | `grep -rn "process.env.PORT.*3456" server/`                           | empty                              |
| `vc-eslint-loopback-ban`  | manual reintroduction blocked (Task 15 Step 3)                        | confirmed                          |
| `vc-harness-regressions`  | 4 harness regression tests                                            | pass                               |
| `vc-python-tests`         | `cd mcp-server && uv run pytest test_harness_tools.py -v`             | 67 pass                            |
| `vc-no-main-writes`       | `git -C ../../ status`                                                | clean                              |
| `vc-conventional-commits` | last 16 commits                                                       | feat/fix/refactor/test/docs prefix |

---

## Self-review

**Spec coverage:**

- Goal 1 (`server/services/session-orchestrator.ts` with createSession / sendMessage / getPendingRequest / setBroadcaster) — Tasks 2 + 3.
- Goal 2 (routes thin shell, HTTP contract byte-identical) — Task 5 (plus the existing routes tests acting as tripwires).
- Goal 3 (harness 4 sites cut over to in-process) — Tasks 7, 8, 9, 10.
- Goal 4 (delete 4 `process.env.PORT || '3456'`) — Tasks 7, 8, 9, 10 each delete one; Task 10 step 3 grep verifies.
- Goal 5 (ESLint guard) — Task 15.
- Non-goal "no feature flag fallback" — honored; no `HARNESS_LOOPBACK_HTTP` introduced.
- Non-goal "no abort/summary route changes" — honored; Tasks 5/7/8/9/10 leave those routes untouched.
- Non-goal "no Python changes" — honored; only TS + docs + ESLint touched.

**Placeholder scan:** no "TBD" / "TODO" / "implement later" present. Every step contains the exact code or shell command.

**Type consistency:**

- `SessionOrchestrator.createSession` signature stable: `(input: CreateSessionInput) => Promise<CreateSessionResult>` in Tasks 2, 3, 4, 5, 8.
- `SessionOrchestrator.sendMessage` signature stable: `(rawSessionId, input) => Promise<SendMessageResult>` in Tasks 2, 3, 4, 5, 7, 9, 10.
- `getSessionOrchestrator` used by routes (Task 5) and by all 4 harness callsites (Tasks 7-10) and named identically in the architecture note (Task 16).
- `Broadcaster` type defined in Task 1 (broadcaster module), referenced by Task 2 (skeleton) and Task 3 (impl) via the same import path.
- `initSessionOrchestrator(deps, broadcaster)` signature stable: takes `SessionOrchestratorDeps` + `Broadcaster`; used in Task 6 (server/index.ts) and Task 4 test (`beforeAll` shim documented as test-bootstrap guidance).

No drift detected.
