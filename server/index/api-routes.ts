/**
 * API Routes Module
 *
 * Route mounting and API endpoint configuration.
 */

import fs, { promises as fsPromises } from 'fs';
import os from 'os';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';

import mime from 'mime-types';

// Route imports

import { getActiveClaudeSDKSessions, acknowledgeSessionCompletion } from '@server/claude-sdk';
import { stripSessionKnowledgeBlocks } from '@server/claude-sdk/session-knowledge-extractor';
import { archiveDb } from '@server/database/archive';
import { db } from '@server/database/connection';
import { sessionLinksDb } from '@server/database/knowledge';
import { messageIndexDb, sessionMetadataDb } from '@server/database/sessions';
import { harnessDb } from '@server/harness/database/harness-db';
import { SESSION_STATUS, AI_MASTER_WORKSPACE } from '@server/index/config';
import { getFileTree } from '@server/index/file-tree';
import { broadcastProgress } from '@server/index/projects-watcher';
import {
  getPtySessionsMap,
  getWss,
  generateLoadId,
  setCurrentLoadId,
  getPendingGetProjectsPromise,
  setPendingGetProjectsPromise,
  setIsGetProjectsRunning,
  markProjectsCacheDirty,
} from '@server/index/shared-state';
import { validateApiKey, authenticateToken } from '@server/middleware/auth';
import {
  getSessionMessages,
  renameProject,
  deleteSession,
  deleteAllSessions,
  deleteProject,
  addProjectManually,
  extractProjectDirectory,
} from '@server/projects';
import { getSessionChangedFiles } from '@server/projects/changed-files';
import {
  getSessionOutline,
  getSessionOutlineTree,
  getSessionRawEntries,
} from '@server/projects/claude-sessions';
import {
  getDshSessionOutline,
  getDshSessionOutlineTree,
  getDshSessionRawEntries,
} from '@server/projects/dsh-outline';
import {
  getOpencodeSessionOutline,
  getOpencodeSessionOutlineTree,
  getOpencodeSessionRawEntries,
} from '@server/projects/opencode-outline';
import appSessionRepository from '@server/repositories/app-session';
import debugEventsRoutes from '@server/routes/_debug-events';
import agentRoutes from '@server/routes/agent';
import authRoutes from '@server/routes/auth';
import bookmarksRoutes from '@server/routes/bookmarks';
import cliAuthRoutes from '@server/routes/cli-auth';
import codexRoutes from '@server/routes/codex';
import commandsRoutes from '@server/routes/commands';
import cursorRoutes from '@server/routes/cursor';
import debugRoutes from '@server/routes/debug';
import editorRoutes from '@server/routes/editor';
import eventsRoutes from '@server/routes/events';
import gitRoutes from '@server/routes/git';
import hubRoutes from '@server/routes/hub';
import inboxRoutes from '@server/routes/inbox';
import internalApiRoutes from '@server/routes/internal-api';
import mcpRoutes from '@server/routes/mcp';
import mcpUtilsRoutes from '@server/routes/mcp-utils';
import notebooksRoutes from '@server/routes/notebooks';
import projectsRoutes, { WORKSPACES_ROOT, validateWorkspacePath } from '@server/routes/projects';
import publicShareRoutes from '@server/routes/public-share';
import searchRoutes from '@server/routes/search';
import sessionShareRoutes from '@server/routes/session-share';
import settingsRoutes from '@server/routes/settings';
import systemRoutes from '@server/routes/system';
import taskmasterRoutes from '@server/routes/taskmaster';
import tasksRoutes from '@server/routes/tasks';
import ttsRoutes from '@server/routes/tts';
import turnReviewsRoutes from '@server/routes/turn-reviews';
import userRoutes from '@server/routes/user';
import appSessionService from '@server/services/app-session-service';
import { cleanupSessionData, cleanupProjectSessions } from '@server/services/cleanup-service';
import { startInboxConductorHook } from '@server/services/inbox/conductor-hook';
import messageService from '@server/services/message-service';
import projectService from '@server/services/project-service';
import sessionService from '@server/services/session-service';
import { createLogger } from '@server/utils/logger';
import { SessionMessageDtoSchema, SessionMessagesResponseDtoSchema } from '@shared/models';
import { pathToProjectName } from '@shared/utils/project-name';
import { isRecord } from '@shared/utils/record';

import type { SessionMessageDto, SessionMessagesResponseDto } from '@shared/models';
import type { OutlineDetail } from '@shared/models/api/messages';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Application, Request, Response } from 'express';
import type { Readable } from 'stream';
import type { Server as WebSocketServer } from 'ws';

const log = createLogger(import.meta.url);

// Types and Interfaces

/**
 * Derive an archive title from session messages when no explicit title exists.
 * Uses the first human/user message, truncated to 100 chars.
 */
function deriveArchiveTitle(messages: Array<{ role?: string; content?: string }>): string | null {
  const firstUserMsg = messages.find((m) => m.role === 'human' || m.role === 'user');
  if (!firstUserMsg?.content) return null;
  const text = firstUserMsg.content.trim().replace(/\n+/g, ' ');
  return text.length > 100 ? text.slice(0, 97) + '...' : text;
}

interface ActiveSessionInfo {
  key: string;
  projectPath: string;
  sessionId: string;
  status: string;
  lastActivity: number;
  exitCode?: number | null;
  lastUserInput?: string | null;
  source?: string;
}

// SDKSession - kept for documentation/reference but unused
// interface SDKSession {
//   sessionId: string;
//   projectPath: string;
//   status: string;
//   startTime: Date | string;
//   lastUserInput?: string | null;
// }

interface FileTreeItem {
  path: string;
  name: string;
  type: 'file' | 'directory';
  size?: number;
  lastModified?: Date;
}

interface DirectorySuggestion {
  path: string;
  name: string;
  type: 'directory';
}

interface ProjectRequest extends Request {
  params: {
    projectName: string;
    sessionId?: string;
  };
  query: {
    limit?: string;
    offset?: string;
    provider?: string;
    force?: string;
    filePath?: string;
    path?: string;
    projectPath?: string;
  };
  body: {
    displayName?: string;
    path?: string;
    filePath?: string;
    content?: string;
  };
}

interface BrowseFilesystemResponse {
  path: string;
  suggestions: DirectorySuggestion[];
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

function getMessageTimestampMs(msg: unknown): number {
  if (!isRecord(msg)) return 0;
  const tsRaw = msg['timestamp'] ?? msg['created_at'] ?? msg['createdAt'];
  if (typeof tsRaw === 'string' || typeof tsRaw === 'number') {
    return new Date(tsRaw).getTime();
  }
  if (tsRaw instanceof Date) {
    return tsRaw.getTime();
  }
  return 0;
}

function normalizeMessageForDedup(
  msg: unknown
): { role: string; content: string; ts: number } | null {
  if (!isRecord(msg)) return null;

  const message = isRecord(msg.message) ? msg.message : undefined;
  const role =
    typeof message?.role === 'string'
      ? message.role
      : typeof msg.role === 'string'
        ? msg.role
        : null;
  if (!role) return null;

  let content = '';
  const rawContent = message?.content ?? msg.content;
  if (typeof rawContent === 'string') {
    content = rawContent;
  } else if (Array.isArray(rawContent)) {
    content = rawContent
      .filter((item): item is { type: 'text'; text?: string } => {
        return isRecord(item) && item.type === 'text';
      })
      .map((item) => (typeof item.text === 'string' ? item.text : ''))
      .join('\n');
  } else if (rawContent) {
    content = String(rawContent);
  }

  const ts = getMessageTimestampMs(msg);
  return { role, content, ts };
}

function mergeAppAndProviderMessages(
  appMessages: unknown[],
  providerMessages: unknown[]
): unknown[] {
  if (appMessages.length === 0) return providerMessages;
  if (providerMessages.length === 0) return appMessages;

  const providerIndex = providerMessages
    .map(normalizeMessageForDedup)
    .filter((entry): entry is { role: string; content: string; ts: number } => Boolean(entry));

  const dedupedAppMessages = appMessages.filter((msg) => {
    const entry = normalizeMessageForDedup(msg);
    if (!entry) return true;
    return !providerIndex.some(
      (provider) =>
        provider.role === entry.role &&
        provider.content === entry.content &&
        Math.abs(provider.ts - entry.ts) < 5000
    );
  });

  const combined = [...providerMessages, ...dedupedAppMessages];
  const sorted = combined.sort((a, b) => {
    return getMessageTimestampMs(a) - getMessageTimestampMs(b);
  });

  // Final defensive pass: remove near-identical duplicate messages.
  // This guards against occasional replay/echo races where the same
  // user+assistant pair can be appended twice around refresh/reconnect.
  const result: unknown[] = [];
  const recent: Array<{ role: string; content: string; ts: number }> = [];

  for (const msg of sorted) {
    const entry = normalizeMessageForDedup(msg);
    if (!entry) {
      result.push(msg);
      continue;
    }

    const isDuplicate = recent.some(
      (r) =>
        r.role === entry.role && r.content === entry.content && Math.abs(r.ts - entry.ts) < 5000
    );
    if (isDuplicate) continue;

    result.push(msg);
    recent.push(entry);
    if (recent.length > 20) recent.shift();
  }

  return result;
}

interface SessionMessagesResponse {
  messages: SessionMessageDto[];
  hasMore?: boolean;
  total?: number;
  limit?: number | null;
  offset?: number | null;
  paginatedMainCount?: number;
}

function toIsoStringOrUndefined(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
  }
  return undefined;
}

function toTimestampMsOrNow(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isFinite(ms)) return ms;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  return Date.now();
}

function toSessionMessageDto(raw: unknown): {
  id?: string;
  timestamp?: string;
  type?: string;
  message?: { role: string; content: string | unknown[] };
  toolName?: string;
  toolInput?: unknown;
  toolCallId?: string;
  output?: string;
  toolUseResult?: unknown;
  parentToolUseId?: string;
  agentId?: string;
  parentUuid?: string;
  subtype?: string;
  logicalParentUuid?: string;
  isCompactSummary?: boolean;
  compactTrigger?: string;
  compactPreTokens?: number;
  cwd?: string;
} {
  const obj: UnknownRecord = isRecord(raw) ? raw : {};

  const timestamp =
    toIsoStringOrUndefined(obj.timestamp) ??
    toIsoStringOrUndefined(obj['created_at']) ??
    toIsoStringOrUndefined(obj.createdAt);

  const type = typeof obj.type === 'string' ? obj.type : undefined;
  // id falls back to JSONL top-level `uuid` when neither `id` nor `message_id`
  // exist. This is intentional: the uuid is the SDKAssistantMessage.uuid used
  // by resumeSessionAt (rewind) and also populates `sourceId` on the frontend's
  // ConvertedMessage for branch filtering via `filterActiveBranch`.
  const id =
    typeof obj.id === 'string'
      ? obj.id
      : typeof obj['message_id'] === 'string'
        ? (obj['message_id'] as string)
        : typeof obj.uuid === 'string'
          ? (obj.uuid as string)
          : undefined;

  const messageRaw = isRecord(obj.message) ? obj.message : undefined;
  const role =
    typeof messageRaw?.role === 'string'
      ? messageRaw.role
      : typeof obj.role === 'string'
        ? obj.role
        : undefined;

  const contentRaw = messageRaw?.content ?? obj.content;
  let content =
    typeof contentRaw === 'string' || Array.isArray(contentRaw) ? contentRaw : undefined;

  // Strip <session_knowledge> blocks from assistant messages so they don't
  // appear in the frontend when messages are replayed from JSONL.
  if (type === 'assistant' && content !== undefined) {
    if (typeof content === 'string') {
      content = stripSessionKnowledgeBlocks(content);
    } else if (Array.isArray(content)) {
      content = content.map((block) => {
        if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') {
          return { ...block, text: stripSessionKnowledgeBlocks(block.text as string) };
        }
        return block;
      });
    }
  }

  const message =
    role && content !== undefined
      ? {
          role,
          content,
        }
      : undefined;

  return {
    id,
    timestamp,
    type,
    message,
    toolName: typeof obj.toolName === 'string' ? obj.toolName : undefined,
    toolInput: obj.toolInput,
    toolCallId: typeof obj.toolCallId === 'string' ? obj.toolCallId : undefined,
    output: typeof obj.output === 'string' ? obj.output : undefined,
    toolUseResult: obj.toolUseResult,
    parentToolUseId:
      typeof obj.parent_tool_use_id === 'string' ? obj.parent_tool_use_id : undefined,
    agentId: typeof obj.agentId === 'string' ? obj.agentId : undefined,
    parentUuid: typeof obj.parentUuid === 'string' ? obj.parentUuid : undefined,
    subtype: typeof obj.subtype === 'string' ? obj.subtype : undefined,
    logicalParentUuid:
      typeof obj.logicalParentUuid === 'string' ? obj.logicalParentUuid : undefined,
    isCompactSummary: obj.isCompactSummary === true ? true : undefined,
    compactTrigger:
      isRecord(obj.compactMetadata) && typeof obj.compactMetadata.trigger === 'string'
        ? obj.compactMetadata.trigger
        : undefined,
    compactPreTokens:
      isRecord(obj.compactMetadata) && typeof obj.compactMetadata.preTokens === 'number'
        ? obj.compactMetadata.preTokens
        : undefined,
    cwd: typeof obj.cwd === 'string' ? obj.cwd : undefined,
  };
}

function toValidatedSessionMessageDto(raw: unknown): SessionMessageDto {
  const candidate = toSessionMessageDto(raw);
  const parsed = SessionMessageDtoSchema.safeParse(candidate);
  if (!parsed.success) {
    log.warn('[API] Invalid session message DTO candidate', {
      issues: parsed.error.issues.slice(0, 5),
      candidateType: typeof raw,
      messageType: candidate.type,
    });
    return {};
  }
  return parsed.data;
}

function sendSessionMessagesResponse(res: Response, payload: SessionMessagesResponse): void {
  const candidate: SessionMessagesResponseDto = {
    messages: payload.messages,
    ...(typeof payload.hasMore === 'boolean' ? { hasMore: payload.hasMore } : {}),
    ...(typeof payload.total === 'number' ? { total: payload.total } : {}),
    ...(typeof payload.offset === 'number' ? { offset: payload.offset } : {}),
    ...(typeof payload.limit === 'number' ? { limit: payload.limit } : {}),
    ...(typeof payload.paginatedMainCount === 'number'
      ? { paginatedMainCount: payload.paginatedMainCount }
      : {}),
  };
  const parsed = SessionMessagesResponseDtoSchema.safeParse(candidate);
  if (!parsed.success) {
    log.error('[API] Invalid session messages response DTO', {
      issues: parsed.error.issues.slice(0, 5),
      messageCount: payload.messages.length,
    });
    res.json({ messages: [] } as SessionMessagesResponseDto);
    return;
  }
  res.json(parsed.data);
}

// InternalApiRouterOptions - kept for documentation/reference but unused
// interface InternalApiRouterOptions {
//   ptySessionsMap: Map<string, any>;
//   AI_MASTER_WORKSPACE: string;
//   SESSION_STATUS: Record<string, string>;
//   wss: WebSocketServer | null;
// }

// Extend Express Application interface to include locals
declare module 'express-serve-static-core' {
  interface Locals {
    wss?: WebSocketServer;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Get active PTY sessions info for API/broadcast
 */
async function getActiveSessions(): Promise<ActiveSessionInfo[]> {
  const ptySessionsMap = getPtySessionsMap();
  const sessions: ActiveSessionInfo[] = [];
  for (const [key, sessionInfo] of ptySessionsMap) {
    const status =
      typeof sessionInfo.status === 'string' ? sessionInfo.status : SESSION_STATUS.IDLE;
    const projectPath = typeof sessionInfo.projectPath === 'string' ? sessionInfo.projectPath : '';
    const providerSessionId =
      typeof sessionInfo.sessionId === 'string' ? sessionInfo.sessionId : '';
    const exitCode = typeof sessionInfo.exitCode === 'number' ? sessionInfo.exitCode : null;
    const lastActivity = toTimestampMsOrNow(sessionInfo.lastActivity);

    // Convert provider_session_id to app_session_id
    let sessionId = providerSessionId;
    if (providerSessionId) {
      const appSession = await appSessionRepository.findByProviderSessionId(providerSessionId);
      if (appSession) {
        sessionId = appSession.app_session_id;
      }
    }

    sessions.push({
      key,
      projectPath,
      sessionId,
      status,
      lastActivity,
      exitCode,
    });
  }
  return sessions;
}

/**
 * Expand workspace path (handle ~ prefix)
 */
const expandWorkspacePath = (inputPath: string | undefined): string | undefined => {
  if (!inputPath) return inputPath;
  if (inputPath === '~') {
    return WORKSPACES_ROOT;
  }
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(WORKSPACES_ROOT, inputPath.slice(2));
  }
  return inputPath;
};

/**
 * Mount all API routes on the Express app
 */
export function mountRoutes(app: Application, _PORT: number): void {
  const wss = getWss();
  const ptySessionsMap = getPtySessionsMap();

  // Make WebSocket server available to routes
  app.locals.wss = wss ?? undefined;

  // Mount Internal MCP API Routes (localhost only, no auth required)
  // These endpoints are for local MCP servers like AI Master
  // IMPORTANT: Must be defined BEFORE validateApiKey middleware
  const internalApiRouter = internalApiRoutes({
    ptySessionsMap,
    AI_MASTER_WORKSPACE,
    SESSION_STATUS,
    wss: wss ?? undefined,
  });
  app.use('/api/internal', internalApiRouter);

  // Debug routes (development only, no auth)
  app.use('/api/debug', debugRoutes);

  // Dev-only event-emit bridge — NODE_ENV gate at registration time means
  // the route is invisible (true 404) in production. See _debug-events.ts.
  if (process.env.NODE_ENV !== 'production') {
    app.use('/api/_debug', debugEventsRoutes);
  }

  // Optional API key validation (if configured)
  app.use('/api', validateApiKey);

  // Authentication routes (public)
  app.use('/api/auth', authRoutes);

  // Public session-share view (spec §6) — MUST be mounted BEFORE any protected
  // routes and use ONLY authenticateShareToken. No `authenticateToken`.
  app.use('/api/public/share', publicShareRoutes);

  // Owner session-share management (spec §5) — protected by authenticateToken.
  app.use('/api/session-share', sessionShareRoutes);

  // System routes that need to be public (must be before protected routes)
  app.use('/', systemRoutes);

  // Projects API Routes (protected)
  app.use('/api/projects', authenticateToken, projectsRoutes);

  // Git API Routes (protected)
  app.use('/api/git', authenticateToken, gitRoutes);

  // MCP API Routes (protected)
  app.use('/api/mcp', authenticateToken, mcpRoutes);

  // Cursor API Routes (protected)
  app.use('/api/cursor', authenticateToken, cursorRoutes);

  // TaskMaster API Routes (protected)
  app.use('/api/taskmaster', authenticateToken, taskmasterRoutes);

  // Unified Task Layer (S1) — reads across feature_items, session_tasks, job_runs
  app.use('/api/tasks', authenticateToken, tasksRoutes);

  // S3 Event Bus — read-only debug endpoint over the events table
  app.use('/api/events', authenticateToken, eventsRoutes);

  // MCP utilities
  app.use('/api/mcp-utils', authenticateToken, mcpUtilsRoutes);

  // Commands API Routes (protected)
  app.use('/api/commands', authenticateToken, commandsRoutes);

  // Settings API Routes (protected)
  app.use('/api/settings', authenticateToken, settingsRoutes);

  // CLI Authentication API Routes (protected)
  app.use('/api/cli', authenticateToken, cliAuthRoutes);

  // User API Routes (protected)
  app.use('/api/user', authenticateToken, userRoutes);

  // Notebooks API Routes (protected)
  app.use('/api/notebooks', authenticateToken, notebooksRoutes);

  // Turn Review Routes (protected)
  app.use('/api/turn-reviews', authenticateToken, turnReviewsRoutes);

  // Bookmark Routes (protected)
  app.use('/api/bookmarks', authenticateToken, bookmarksRoutes);

  // Conductor Hub API Routes (protected) — S5b §11
  app.use('/api/hub', authenticateToken, hubRoutes);

  // Inbox API Routes (protected) — S6 §4
  app.use('/api/inbox', inboxRoutes);

  // S6 §5.5 — start the bus subscriber once per process.
  try {
    startInboxConductorHook();
  } catch (err) {
    log.warn('inbox: conductor-hook start failed', { err });
  }

  // Codex API Routes (protected)
  app.use('/api/codex', authenticateToken, codexRoutes);

  // Editor API Routes (openvscode-server management + proxy)
  app.use('/api/editor', editorRoutes);

  // Search API Routes (protected)
  app.use('/api', authenticateToken, searchRoutes);

  // TTS Routes (auth applied per-route: voices is public, speak requires auth)
  app.use('/api/tts', ttsRoutes);

  // Agent API Routes (uses API key authentication)
  app.use('/api/agent', agentRoutes);

  // AI Master workspace info endpoint (protected)
  app.get('/api/ai-master/workspace', authenticateToken, (req: Request, res: Response) => {
    res.json({
      workspacePath: AI_MASTER_WORKSPACE,
      // The encoded project name that Claude Code will use
      projectName: pathToProjectName(AI_MASTER_WORKSPACE),
    });
  });

  // Active sessions API endpoint (protected)
  app.get('/api/active-sessions', authenticateToken, async (req: Request, res: Response) => {
    try {
      // Get PTY sessions (now async)
      const ptySessions = await getActiveSessions();

      // Get SDK sessions (Claude chat sessions)
      const sdkSessions = getActiveClaudeSDKSessions();

      // Convert SDK session IDs to app-session-xxx format
      const formattedSdkSessions: ActiveSessionInfo[] = [];
      for (const session of sdkSessions) {
        let sessionId = session.sessionId;

        // Convert provider_session_id to app_session_id
        if (sessionId) {
          const appSession = await appSessionRepository.findByProviderSessionId(sessionId);
          if (appSession) {
            sessionId = appSession.app_session_id;
          }
        }

        formattedSdkSessions.push({
          key: `sdk_${session.sessionId}`,
          projectPath: session.projectPath ?? '',
          sessionId: sessionId,
          status: session.status,
          lastActivity: toTimestampMsOrNow(session.startTime),
          lastUserInput: session.lastUserInput || null,
          source: 'sdk',
        });
      }

      // Merge both session types
      const allSessions = [...ptySessions, ...formattedSdkSessions];

      res.json({
        sessions: allSessions,
        statuses: SESSION_STATUS,
      });
    } catch (error) {
      log.error('[API] Error fetching active sessions:', { err: error });
      res.status(500).json({
        error: 'Failed to fetch active sessions',
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // Acknowledge a completed/failed session (removes it from active sessions)
  // Called when user views the session after completion
  app.post(
    '/api/sessions/:sessionId/acknowledge',
    authenticateToken,
    async (req: Request, res: Response) => {
      const { sessionId } = req.params;
      // Frontend sends app session ID, but activeSessions map is keyed by provider session ID
      const providerSessionId =
        await appSessionService.resolveProviderSessionIdByAppSession(sessionId);
      const removed = acknowledgeSessionCompletion(providerSessionId ?? sessionId);
      res.json({ success: true, removed });
    }
  );

  // API Routes (protected)
  app.get('/api/projects', authenticateToken, async (req: Request, res: Response) => {
    try {
      const pending =
        getPendingGetProjectsPromise<Awaited<ReturnType<typeof projectService.listProjects>>>();
      if (pending) {
        const projects = await pending;
        res.json(projects);
        return;
      }

      // Generate new load ID for this operation
      const newLoadId = generateLoadId();
      setCurrentLoadId(newLoadId);

      setIsGetProjectsRunning(true);
      const loadPromise = projectService.listProjects({
        refresh: false,
        progressCallback: (progress: unknown) => {
          if (!isRecord(progress)) return;
          const maybeProgress = {
            progress: typeof progress.progress === 'number' ? progress.progress : undefined,
            step: typeof progress.step === 'string' ? progress.step : undefined,
            total: typeof progress.total === 'number' ? progress.total : undefined,
            current: typeof progress.current === 'number' ? progress.current : undefined,
          };
          if (maybeProgress.progress === undefined || !maybeProgress.step) return;
          broadcastProgress({
            progress: maybeProgress.progress,
            step: maybeProgress.step,
            total: maybeProgress.total,
            current: maybeProgress.current,
          });
        },
      });
      setPendingGetProjectsPromise(loadPromise);
      const projects = await loadPromise;
      res.json(projects);
    } catch (error: unknown) {
      res.status(500).json({ error: getErrorMessage(error) });
    } finally {
      setPendingGetProjectsPromise(null);
      setIsGetProjectsRunning(false);
    }
  });

  // Middleware: resolve project identity.
  // If `?projectPath=` query param is provided and :projectName is the literal
  // placeholder default, encode projectPath and inject it as projectName.
  // This allows callers to pass raw project paths instead of pre-encoded names.
  app.param('projectName', (req: Request, _res: Response, next, _value: string) => {
    if (req.query.projectPath) {
      req.params.projectName = pathToProjectName(req.query.projectPath as string);
    }
    next();
  });

  app.get(
    '/api/projects/:projectName/sessions',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { limit = '5', offset = '0', provider = 'all' } = req.query;
        const result = await sessionService.listSessions(req.params.projectName, {
          limit: parseInt(limit, 10),
          offset: parseInt(offset, 10),
          provider: typeof provider === 'string' ? provider : 'all',
        });

        // Enrich sessions with hasPgeData (Planner sessions own a feature list)
        const sessionIds = result.sessions.map((s) => s.id);
        const pgeSet = harnessDb.getFeatureListSessionIds(sessionIds);
        const linkCounts = sessionLinksDb.getLinkCounts(sessionIds);
        const sessions = result.sessions.map((s) => ({
          ...s,
          hasPgeData: pgeSet.has(s.id),
          linkCount: linkCounts.get(s.id) ?? 0,
        }));

        res.json({ ...result, sessions });
      } catch (error: unknown) {
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Get messages for a specific session
  app.get(
    '/api/projects/:projectName/sessions/:sessionId/messages',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName, sessionId } = req.params;
        const { limit, offset } = req.query;

        // Parse limit and offset if provided
        const parsedLimit = limit ? parseInt(limit, 10) : null;
        const parsedOffset = offset ? parseInt(offset, 10) : 0;

        const appSession = await appSessionService.getAppSessionById(sessionId!);
        if (appSession) {
          const providerSessionId = appSession.provider_session_id || null;
          const appMessageResult = messageIndexDb.getMessagesBySession(sessionId!, {
            limit: parsedLimit,
            offset: parsedOffset,
          });

          const appMessages = appMessageResult.messages.map((msg) => ({
            id: msg.message_id,
            message: {
              role: msg.role,
              content: msg.content,
            },
            timestamp: msg.created_at,
            session_id: sessionId,
          }));
          const appDtoMessages = appMessages.map(toValidatedSessionMessageDto);

          if (!providerSessionId) {
            sendSessionMessagesResponse(res, {
              messages: appDtoMessages,
              total: appMessageResult.total,
              hasMore: appMessageResult.hasMore,
              offset: appMessageResult.offset,
              limit: appMessageResult.limit,
            });
            return;
          }

          const providerResult = await messageService.getMessages(providerSessionId, {
            projectName,
            projectPath: appSession.project_path,
            limit: parsedLimit ?? undefined,
            offset: parsedOffset,
            provider: appSession.provider || 'claude',
          });

          if (typeof providerResult.total === 'number' && providerResult.total >= 0) {
            void appSessionRepository.update(sessionId!, {
              message_count: providerResult.total,
              last_activity: new Date().toISOString(),
            });
          }

          const providerMessages: UnknownRecord[] = Array.isArray(providerResult.messages)
            ? providerResult.messages.map((msg) => {
                const base: UnknownRecord = isRecord(msg) ? msg : {};
                return { ...base, session_id: sessionId };
              })
            : [];

          // Prefer provider messages when available. App-indexed messages are a
          // local cache/echo and can duplicate provider history for app-session
          // backed sessions.
          const useProviderOnly = providerMessages.length > 0;
          const mergedMessages = useProviderOnly
            ? providerMessages
            : mergeAppAndProviderMessages(appMessages, providerMessages);
          const dtoMessages = mergedMessages.map(toValidatedSessionMessageDto);

          sendSessionMessagesResponse(res, {
            messages: dtoMessages,
            total: Math.max(providerResult.total || 0, mergedMessages.length),
            hasMore: providerResult.hasMore || false,
            offset: providerResult.offset,
            limit: providerResult.limit,
          });
          return;
        }

        const result: unknown = await getSessionMessages(
          projectName,
          sessionId!,
          parsedLimit,
          parsedOffset
        );

        // Handle both old and new response formats
        if (Array.isArray(result)) {
          // Backward compatibility: no pagination parameters were provided
          sendSessionMessagesResponse(res, {
            messages: result.map(toValidatedSessionMessageDto),
          });
        } else if (isRecord(result)) {
          // New format with pagination info
          const messages = Array.isArray(result.messages) ? result.messages : [];
          sendSessionMessagesResponse(res, {
            ...result,
            messages: messages.map(toValidatedSessionMessageDto),
          });
        } else {
          sendSessionMessagesResponse(res, { messages: [] });
        }
      } catch (error: unknown) {
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Helper: resolve app-session ID and detect provider for outline endpoints
  async function resolveOutlineSession(
    sessionId: string
  ): Promise<{ resolvedSessionId: string; provider: string | undefined }> {
    if (!sessionId.startsWith('app-')) {
      return { resolvedSessionId: sessionId, provider: undefined };
    }
    const appSession = await appSessionService.getAppSessionById(sessionId);
    return {
      resolvedSessionId: appSession?.provider_session_id ?? sessionId,
      provider: appSession?.provider ?? undefined,
    };
  }

  // Get session outline
  app.get(
    '/api/projects/:projectName/sessions/:sessionId/outline',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName, sessionId } = req.params;
        const detail = ((req.query as Record<string, string>).detail as string) || 'user_only';

        const { resolvedSessionId, provider } = await resolveOutlineSession(sessionId!);

        if (provider === 'opencode') {
          const outline = await getOpencodeSessionOutline(
            resolvedSessionId,
            detail as OutlineDetail
          );
          return res.json(outline);
        }

        if (provider === 'dsh') {
          const outline = await getDshSessionOutline(resolvedSessionId, detail as OutlineDetail);
          return res.json(outline);
        }

        const outline = await getSessionOutline(
          projectName!,
          resolvedSessionId,
          detail as OutlineDetail
        );
        res.json(outline);
      } catch (error: unknown) {
        log.error('Error fetching session outline:', { err: error });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Get session outline tree (forest view)
  app.get(
    '/api/projects/:projectName/sessions/:sessionId/outline/tree',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName, sessionId } = req.params;
        const detail = ((req.query as Record<string, string>).detail as string) || 'full';

        const { resolvedSessionId, provider } = await resolveOutlineSession(sessionId!);

        if (provider === 'opencode') {
          const forest = await getOpencodeSessionOutlineTree(
            resolvedSessionId,
            detail as OutlineDetail
          );
          return res.json(forest);
        }

        if (provider === 'dsh') {
          const forest = await getDshSessionOutlineTree(resolvedSessionId, detail as OutlineDetail);
          return res.json(forest);
        }

        const forest = await getSessionOutlineTree(
          projectName!,
          resolvedSessionId,
          detail as OutlineDetail
        );
        res.json(forest);
      } catch (error: unknown) {
        log.error('Error fetching session outline tree:', { err: error });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Get raw JSONL entries (debugging view)
  app.get(
    '/api/projects/:projectName/sessions/:sessionId/outline/raw',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName, sessionId } = req.params;
        const file = ((req.query as Record<string, string>).file as string) || 'main';
        const types = (req.query as Record<string, string>).types
          ? ((req.query as Record<string, string>).types as string).split(',')
          : undefined;
        const offset = parseInt((req.query as Record<string, string>).offset as string) || 0;
        const limit = parseInt((req.query as Record<string, string>).limit as string) || 200;

        const { resolvedSessionId, provider } = await resolveOutlineSession(sessionId!);

        if (provider === 'opencode') {
          const result = await getOpencodeSessionRawEntries(resolvedSessionId, {
            types,
            offset,
            limit,
          });
          return res.json(result);
        }

        if (provider === 'dsh') {
          const result = await getDshSessionRawEntries(resolvedSessionId, {
            types,
            offset,
            limit,
          });
          return res.json(result);
        }

        const result = await getSessionRawEntries(projectName!, resolvedSessionId, {
          file,
          types,
          offset,
          limit,
        });
        res.json(result);
      } catch (error: unknown) {
        log.error('Error fetching raw JSONL entries:', { err: error });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Get session changed files (from file-history-snapshot entries)
  app.get(
    '/api/projects/:projectName/sessions/:sessionId/outline/changed-files',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName, sessionId } = req.params;
        const { resolvedSessionId } = await resolveOutlineSession(sessionId!);
        const result = await getSessionChangedFiles(projectName!, resolvedSessionId);
        res.json(result);
      } catch (error: unknown) {
        log.error('Error fetching session changed files:', { err: error });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Rename project endpoint
  app.put(
    '/api/projects/:projectName/rename',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { displayName } = req.body;
        if (!displayName) {
          return res.status(400).json({ error: 'Display name is required' });
        }
        await renameProject(req.params.projectName, displayName);
        res.json({ success: true });
      } catch (error: unknown) {
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Update session title (tag)
  app.put(
    '/api/projects/:projectName/sessions/:sessionId/title',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { sessionId } = req.params;
        const { title } = req.body as { title?: string | null };

        // Use direct SQL to allow clearing title to NULL (COALESCE in updateAppSession prevents that)
        const result = db
          .prepare(
            'UPDATE app_sessions SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE app_session_id = ?'
          )
          .run(title || null, sessionId);

        if ((result as { changes: number }).changes > 0) {
          // Mark the watcher's projects cache as stale so the next lightweight
          // broadcast picks up the DB-only change instead of pushing old data.
          markProjectsCacheDirty();
          res.json({ success: true });
        } else {
          res.status(404).json({ error: 'Session not found' });
        }
      } catch (error: unknown) {
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Delete session endpoint
  app.delete(
    '/api/projects/:projectName/sessions/:sessionId',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName, sessionId } = req.params;
        log.info(`[API] Deleting session: ${sessionId} from project: ${projectName}`);

        // --- Archive before delete ---
        try {
          const appSessionForArchive = await appSessionService.getAppSessionById(sessionId!);
          const providerSessionIdForArchive =
            appSessionForArchive?.provider_session_id || sessionId!;

          const { messages: indexedMessages } = messageIndexDb.getMessagesBySession(
            providerSessionIdForArchive,
            { limit: null }
          );

          const metadata = sessionMetadataDb.getSessionMetadata(providerSessionIdForArchive);

          archiveDb.archiveSession({
            sessionId: providerSessionIdForArchive,
            projectPath: appSessionForArchive?.project_path || projectName!.replace(/-/g, '/'),
            provider: appSessionForArchive?.provider || 'claude',
            title: appSessionForArchive?.title || deriveArchiveTitle(indexedMessages) || null,
            summary: appSessionForArchive?.summary || null,
            model: metadata?.model || null,
            messageCount: appSessionForArchive?.message_count || indexedMessages.length,
            createdAt: appSessionForArchive?.created_at || null,
            lastActivity: appSessionForArchive?.last_activity || null,
            messages: indexedMessages.map((m) => ({
              message_id: m.message_id,
              role: m.role,
              content: m.content,
              created_at: m.created_at,
            })),
          });
        } catch (archiveErr: unknown) {
          const sqliteErr = archiveErr as { code?: string; message?: string };
          if (sqliteErr.code !== 'SQLITE_CONSTRAINT_UNIQUE') {
            log.error('[Archive] Failed to archive session:', { err: archiveErr });
            return res.status(500).json({
              error: 'Failed to archive session before deletion. Session was NOT deleted.',
              details: sqliteErr.message,
            });
          }
        }
        // --- End archive ---

        // App-session aware deletion:
        // The UI uses `appSessionId` (`app-*`) as the canonical session identifier.
        // Providers (e.g. Claude) still store sessions by provider session id.
        const appSession = await appSessionService.getAppSessionById(sessionId!);
        if (appSession) {
          const provider = appSession.provider || 'claude';
          const providerSessionId = appSession.provider_session_id || null;

          if (providerSessionId) {
            try {
              await sessionService.deleteSession(providerSessionId, { projectName, provider });
            } catch (err) {
              // Treat missing provider session as a non-fatal cleanup case.
              log.warn(
                `[API] Provider session delete failed (continuing cleanup). appSessionId=${sessionId} providerSessionId=${providerSessionId}:`,
                { err }
              );
            }
          }

          // Clean up all session-associated resources (in-memory + DB).
          cleanupSessionData(sessionId!);

          // Remove the app session record so it no longer appears in session lists.
          await appSessionRepository.delete(sessionId!);

          log.info(
            `[API] App session ${sessionId} deleted successfully (providerSessionId=${providerSessionId ?? 'none'})`
          );
          res.json({ success: true });
          return;
        }

        // Legacy provider-session delete path (backward compatibility)
        await deleteSession(projectName, sessionId!);
        log.info(`[API] Session ${sessionId} deleted successfully`);
        res.json({ success: true });
      } catch (error: unknown) {
        log.error(`[API] Error deleting session ${req.params.sessionId}:`, { err: error });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Delete all sessions from a project endpoint
  app.delete(
    '/api/projects/:projectName/sessions',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        log.info(`[API] Deleting all sessions from project: ${projectName}`);

        // Clean up in-memory and DB resources for all sessions in this project.
        try {
          let projectPath: string;
          try {
            projectPath = await extractProjectDirectory(projectName!);
          } catch {
            projectPath = projectName!.replace(/-/g, '/');
          }
          const sessions = await appSessionRepository.findByProject(projectPath);
          const sessionIds = sessions.map((s) => s.app_session_id);
          if (sessionIds.length > 0) {
            cleanupProjectSessions(sessionIds);
          }
        } catch (cleanupErr) {
          log.warn('[API] Failed to clean up session resources during deleteAllSessions:', {
            err: cleanupErr,
          });
        }

        await deleteAllSessions(projectName);
        log.info(`[API] All sessions deleted from project ${projectName}`);
        res.json({ success: true });
      } catch (error: unknown) {
        log.error(`[API] Error deleting all sessions from project ${req.params.projectName}:`, {
          err: error,
        });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Delete project endpoint (force=true to delete with sessions)
  app.delete(
    '/api/projects/:projectName',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const force = req.query.force === 'true';

        // --- Archive all sessions before project delete ---
        if (force) {
          try {
            let projectPath: string;
            try {
              projectPath = await extractProjectDirectory(projectName!);
            } catch {
              projectPath = projectName!.replace(/-/g, '/');
            }
            const sessions = await appSessionRepository.findByProject(projectPath);

            for (const session of sessions) {
              const providerSessionId = session.provider_session_id || session.app_session_id;
              try {
                const { messages: indexedMessages } = messageIndexDb.getMessagesBySession(
                  providerSessionId,
                  {
                    limit: null,
                  }
                );
                const metadata = sessionMetadataDb.getSessionMetadata(providerSessionId);

                archiveDb.archiveSession({
                  sessionId: providerSessionId,
                  projectPath: session.project_path,
                  provider: session.provider || 'claude',
                  title: session.title || deriveArchiveTitle(indexedMessages) || null,
                  summary: session.summary || null,
                  model: metadata?.model || null,
                  messageCount: session.message_count || indexedMessages.length,
                  createdAt: session.created_at || null,
                  lastActivity: session.last_activity || null,
                  messages: indexedMessages.map((m) => ({
                    message_id: m.message_id,
                    role: m.role,
                    content: m.content,
                    created_at: m.created_at,
                  })),
                });
              } catch (archiveErr: unknown) {
                const sqliteErr = archiveErr as {
                  code?: string;
                  message?: string;
                };
                if (sqliteErr.code !== 'SQLITE_CONSTRAINT_UNIQUE') {
                  log.error(`[Archive] Failed to archive session ${providerSessionId}:`, {
                    err: archiveErr,
                  });
                  return res.status(500).json({
                    error: `Failed to archive session ${providerSessionId}. Project was NOT deleted.`,
                    details: sqliteErr.message,
                  });
                }
              }
            }
          } catch (listErr) {
            log.error('[Archive] Failed to list sessions for archiving:', { err: listErr });
            return res.status(500).json({
              error: 'Failed to list sessions for archiving. Project was NOT deleted.',
            });
          }
        }
        // --- End archive ---

        await deleteProject(projectName, force);
        res.json({ success: true });
      } catch (error: unknown) {
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Create project endpoint
  app.post(
    '/api/projects/create',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { path: projectPath } = req.body;

        if (!projectPath || !projectPath.trim()) {
          return res.status(400).json({ error: 'Project path is required' });
        }

        const project = await addProjectManually(projectPath.trim());
        res.json({ success: true, project });
      } catch (error: unknown) {
        log.error('Error creating project:', { err: error });
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Browse filesystem endpoint for project suggestions
  app.get('/api/browse-filesystem', authenticateToken, async (req: Request, res: Response) => {
    try {
      const { path: dirPath } = req.query as { path?: string };

      log.debug(`[API] Browse filesystem request for path: ${dirPath}`);
      log.debug(`[API] WORKSPACES_ROOT is: ${WORKSPACES_ROOT}`);
      // Default to home directory if no path provided
      const defaultRoot = WORKSPACES_ROOT;
      let targetPath = dirPath ? expandWorkspacePath(dirPath) : defaultRoot;

      if (!targetPath) {
        return res.status(400).json({ error: 'Invalid path' });
      }

      // Resolve and normalize the path
      targetPath = path.resolve(targetPath);

      // Security check - ensure path is within allowed workspace root
      const validation = await validateWorkspacePath(targetPath);
      if (!validation.valid) {
        return res.status(403).json({ error: validation.error });
      }
      const resolvedPath = validation.resolvedPath || targetPath;

      // Security check - ensure path is accessible
      try {
        await fs.promises.access(resolvedPath);
        const stats = await fs.promises.stat(resolvedPath);

        if (!stats.isDirectory()) {
          return res.status(400).json({ error: 'Path is not a directory' });
        }
      } catch (_err) {
        return res.status(404).json({ error: 'Directory not accessible' });
      }

      // Use existing getFileTree function with shallow depth (only direct children)
      const fileTree = await getFileTree(resolvedPath, 1, 0, false); // maxDepth=1, showHidden=false

      // Filter only directories and format for suggestions
      const directories: DirectorySuggestion[] = fileTree
        .filter((item: FileTreeItem) => item.type === 'directory')
        .map((item: FileTreeItem) => ({
          path: item.path,
          name: item.name,
          type: 'directory' as const,
        }))
        .sort((a: DirectorySuggestion, b: DirectorySuggestion) => {
          const aHidden = a.name.startsWith('.');
          const bHidden = b.name.startsWith('.');
          if (aHidden && !bHidden) return 1;
          if (!aHidden && bHidden) return -1;
          return a.name.localeCompare(b.name);
        });

      // Add common directories if browsing home directory
      const suggestions: DirectorySuggestion[] = [];
      let resolvedWorkspaceRoot = defaultRoot;
      try {
        resolvedWorkspaceRoot = await fsPromises.realpath(defaultRoot);
      } catch (_error) {
        // Use default root as-is if realpath fails
      }
      if (resolvedPath === resolvedWorkspaceRoot) {
        const commonDirs = [
          'Desktop',
          'Documents',
          'Projects',
          'Development',
          'Dev',
          'Code',
          'workspace',
        ];
        const existingCommon = directories.filter((dir) => commonDirs.includes(dir.name));
        const otherDirs = directories.filter((dir) => !commonDirs.includes(dir.name));

        suggestions.push(...existingCommon, ...otherDirs);
      } else {
        suggestions.push(...directories);
      }

      const response: BrowseFilesystemResponse = {
        path: resolvedPath,
        suggestions: suggestions,
      };

      res.json(response);
    } catch (error) {
      log.error('Error browsing filesystem:', { err: error });
      res.status(500).json({ error: 'Failed to browse filesystem' });
    }
  });

  app.post('/api/create-folder', authenticateToken, async (req: Request, res: Response) => {
    try {
      const { path: folderPath } = req.body as { path?: string };
      if (!folderPath) {
        return res.status(400).json({ error: 'Path is required' });
      }
      const expandedPath = expandWorkspacePath(folderPath);
      if (!expandedPath) {
        return res.status(400).json({ error: 'Invalid path' });
      }
      const resolvedInput = path.resolve(expandedPath);
      const validation = await validateWorkspacePath(resolvedInput);
      if (!validation.valid) {
        return res.status(403).json({ error: validation.error });
      }
      const targetPath = validation.resolvedPath || resolvedInput;
      const parentDir = path.dirname(targetPath);
      try {
        await fs.promises.access(parentDir);
      } catch (_err) {
        return res.status(404).json({ error: 'Parent directory does not exist' });
      }
      try {
        await fs.promises.access(targetPath);
        return res.status(409).json({ error: 'Folder already exists' });
      } catch (_err) {
        // Folder doesn't exist, which is what we want
      }
      try {
        await fs.promises.mkdir(targetPath, { recursive: false });
        res.json({ success: true, path: targetPath });
      } catch (mkdirError: unknown) {
        if (getErrorCode(mkdirError) === 'EEXIST') {
          return res.status(409).json({ error: 'Folder already exists' });
        }
        throw mkdirError;
      }
    } catch (error) {
      log.error('Error creating folder:', { err: error });
      res.status(500).json({ error: 'Failed to create folder' });
    }
  });

  // Read file content endpoint
  app.get(
    '/api/projects/:projectName/file',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const { filePath } = req.query;

        log.debug(`File read request: ${projectName} ${filePath}`);

        // Security: ensure the requested path is inside the project root or allowed directories
        if (!filePath) {
          return res.status(400).json({ error: 'Invalid file path' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
          return res.status(404).json({ error: 'Project not found' });
        }

        // Handle both absolute and relative paths
        const resolved = path.isAbsolute(filePath)
          ? path.resolve(filePath)
          : path.resolve(projectRoot, filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;

        // Allow access to system temp directories (for screenshots, etc.)
        // and centralized storage for images and other UI data
        const centralizedStoragePath =
          path.join(process.cwd(), '.claude-code-ui', 'projects') + path.sep;
        const allowedTempPaths = [
          '/tmp/',
          '/private/tmp/',
          '/var/folders/',
          os.tmpdir() + path.sep,
          path.join(os.homedir(), '.agent-browser', 'tmp') + path.sep,
          centralizedStoragePath, // Centralized image storage
        ];
        const isInProjectRoot = resolved.startsWith(normalizedRoot);
        const isInAllowedTemp = allowedTempPaths.some((p) => resolved.startsWith(p));

        if (!isInProjectRoot && !isInAllowedTemp) {
          return res
            .status(403)
            .json({ error: 'Path must be under project root or temp directory' });
        }

        const content = await fsPromises.readFile(resolved, 'utf8');
        res.json({ content, path: resolved });
      } catch (error: unknown) {
        log.error('Error reading file:', { err: error });
        if (getErrorCode(error) === 'ENOENT') {
          res.status(404).json({ error: 'File not found' });
        } else if (getErrorCode(error) === 'EACCES') {
          res.status(403).json({ error: 'Permission denied' });
        } else {
          res.status(500).json({ error: getErrorMessage(error) });
        }
      }
    }
  );

  // Serve binary file content endpoint (for images, etc.)
  app.get(
    '/api/projects/:projectName/files/content',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const { path: filePath } = req.query;

        log.debug(`Binary file serve request: ${projectName} ${filePath}`);

        // Security: ensure the requested path is inside the project root or allowed directories
        if (!filePath) {
          return res.status(400).json({ error: 'Invalid file path' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
          return res.status(404).json({ error: 'Project not found' });
        }

        const resolved = path.resolve(filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;

        // Allow access to system temp directories (for screenshots, etc.)
        // and centralized storage for images
        const centralizedStoragePath =
          path.join(process.cwd(), '.claude-code-ui', 'projects') + path.sep;
        const allowedTempPaths = [
          '/tmp/',
          '/private/tmp/',
          '/var/folders/',
          os.tmpdir() + path.sep,
          path.join(os.homedir(), '.agent-browser', 'tmp') + path.sep,
          centralizedStoragePath, // Centralized image storage
        ];
        const isInProjectRoot = resolved.startsWith(normalizedRoot);
        const isInAllowedTemp = allowedTempPaths.some((p) => resolved.startsWith(p));

        if (!isInProjectRoot && !isInAllowedTemp) {
          return res
            .status(403)
            .json({ error: 'Path must be under project root or temp directory' });
        }

        // Check if file exists
        try {
          await fsPromises.access(resolved);
        } catch (_error) {
          return res.status(404).json({ error: 'File not found' });
        }

        // Get file extension and set appropriate content type
        const mimeType = mime.lookup(resolved) || 'application/octet-stream';
        res.setHeader('Content-Type', mimeType);

        // Stream the file
        const fileStream: Readable = fs.createReadStream(resolved);
        fileStream.pipe(res);

        fileStream.on('error', (error: Error) => {
          log.error('Error streaming file:', { err: error });
          if (!res.headersSent) {
            res.status(500).json({ error: 'Error reading file' });
          }
        });
      } catch (error: unknown) {
        log.error('Error serving binary file:', { err: error });
        if (!res.headersSent) {
          res.status(500).json({ error: getErrorMessage(error) });
        }
      }
    }
  );

  // Save file content endpoint
  app.put(
    '/api/projects/:projectName/file',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const { filePath, content } = req.body;

        log.debug(`File save request: ${projectName} ${filePath}`);

        // Security: ensure the requested path is inside the project root
        if (!filePath) {
          return res.status(400).json({ error: 'Invalid file path' });
        }

        if (content === undefined) {
          return res.status(400).json({ error: 'Content is required' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
          return res.status(404).json({ error: 'Project not found' });
        }

        // Handle both absolute and relative paths
        const resolved = path.isAbsolute(filePath)
          ? path.resolve(filePath)
          : path.resolve(projectRoot, filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;
        if (!resolved.startsWith(normalizedRoot)) {
          return res.status(403).json({ error: 'Path must be under project root' });
        }

        // Write the new content
        await fsPromises.writeFile(resolved, content, 'utf8');

        res.json({
          success: true,
          path: resolved,
          message: 'File saved successfully',
        });
      } catch (error: unknown) {
        log.error('Error saving file:', { err: error });
        if (getErrorCode(error) === 'ENOENT') {
          res.status(404).json({ error: 'File or directory not found' });
        } else if (getErrorCode(error) === 'EACCES') {
          res.status(403).json({ error: 'Permission denied' });
        } else {
          res.status(500).json({ error: getErrorMessage(error) });
        }
      }
    }
  );

  // Rename file/directory endpoint
  app.post(
    '/api/projects/:projectName/file/rename',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const { oldPath, newPath } = req.body as { oldPath?: string; newPath?: string };

        if (!oldPath || !newPath) {
          return res.status(400).json({ error: 'oldPath and newPath are required' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
          return res.status(404).json({ error: 'Project not found' });
        }

        const resolvedOld = path.isAbsolute(oldPath)
          ? path.resolve(oldPath)
          : path.resolve(projectRoot, oldPath);
        const resolvedNew = path.isAbsolute(newPath)
          ? path.resolve(newPath)
          : path.resolve(projectRoot, newPath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;

        if (!resolvedOld.startsWith(normalizedRoot) || !resolvedNew.startsWith(normalizedRoot)) {
          return res.status(403).json({ error: 'Path must be under project root' });
        }

        // Check source exists
        try {
          await fsPromises.access(resolvedOld);
        } catch (_error) {
          return res.status(404).json({ error: 'Source file or directory not found' });
        }

        // Check target doesn't already exist
        try {
          await fsPromises.access(resolvedNew);
          return res.status(409).json({ error: 'Target path already exists' });
        } catch (_error) {
          // Target doesn't exist, which is what we want
        }

        await fsPromises.rename(resolvedOld, resolvedNew);

        res.json({
          success: true,
          oldPath: resolvedOld,
          newPath: resolvedNew,
          message: 'Renamed successfully',
        });
      } catch (error: unknown) {
        log.error('Error renaming file:', { err: error });
        if (getErrorCode(error) === 'EACCES') {
          res.status(403).json({ error: 'Permission denied' });
        } else {
          res.status(500).json({ error: getErrorMessage(error) });
        }
      }
    }
  );

  // Delete file/directory endpoint
  app.post(
    '/api/projects/:projectName/file/delete',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const { filePath } = req.body;

        if (!filePath) {
          return res.status(400).json({ error: 'filePath is required' });
        }

        const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
        if (!projectRoot) {
          return res.status(404).json({ error: 'Project not found' });
        }

        const resolved = path.isAbsolute(filePath)
          ? path.resolve(filePath)
          : path.resolve(projectRoot, filePath);
        const normalizedRoot = path.resolve(projectRoot) + path.sep;

        if (!resolved.startsWith(normalizedRoot)) {
          return res.status(403).json({ error: 'Path must be under project root' });
        }

        // Check file/directory exists
        let stat;
        try {
          stat = await fsPromises.stat(resolved);
        } catch (_error) {
          return res.status(404).json({ error: 'File or directory not found' });
        }

        if (stat.isDirectory()) {
          await fsPromises.rm(resolved, { recursive: true });
        } else {
          await fsPromises.unlink(resolved);
        }

        res.json({
          success: true,
          path: resolved,
          message: 'Deleted successfully',
        });
      } catch (error: unknown) {
        log.error('Error deleting file:', { err: error });
        if (getErrorCode(error) === 'EACCES') {
          res.status(403).json({ error: 'Permission denied' });
        } else {
          res.status(500).json({ error: getErrorMessage(error) });
        }
      }
    }
  );

  app.get(
    '/api/projects/:projectName/files',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        // Use extractProjectDirectory to get the actual project path
        let actualPath: string | null;
        try {
          actualPath = await extractProjectDirectory(req.params.projectName);
        } catch (error) {
          log.error('Error extracting project directory:', { err: error });
          // Fallback to simple dash replacement
          actualPath = req.params.projectName.replace(/-/g, '/');
        }

        if (!actualPath) {
          return res.status(404).json({ error: 'Project not found' });
        }

        // Check if path exists
        try {
          await fsPromises.access(actualPath);
        } catch (_e) {
          return res.status(404).json({ error: `Project path not found: ${actualPath}` });
        }

        const files = await getFileTree(actualPath, 10, 0, true);
        res.json(files);
      } catch (error: unknown) {
        log.error(`File tree error: ${getErrorMessage(error)}`);
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // Get memory files for a project
  app.get(
    '/api/projects/:projectName/memory',
    authenticateToken,
    async (req: ProjectRequest, res: Response) => {
      try {
        const { projectName } = req.params;
        const homeDir = os.homedir();
        const memoryDir = path.join(homeDir, '.claude', 'projects', projectName, 'memory');

        try {
          await fsPromises.access(memoryDir);
        } catch {
          return res.json({ success: true, files: [] });
        }

        const entries = await fsPromises.readdir(memoryDir, { withFileTypes: true });
        const files = await Promise.all(
          entries
            .filter((e) => e.isFile() && e.name.endsWith('.md'))
            .map(async (e) => {
              const filePath = path.join(memoryDir, e.name);
              const content = await fsPromises.readFile(filePath, 'utf-8');
              return { name: e.name, content };
            })
        );

        // Also read MEMORY.md from the memory directory parent (the project config dir)
        const mainMemoryPath = path.join(homeDir, '.claude', 'projects', projectName, 'MEMORY.md');
        try {
          const mainContent = await fsPromises.readFile(mainMemoryPath, 'utf-8');
          files.unshift({ name: 'MEMORY.md', content: mainContent });
        } catch {
          // MEMORY.md doesn't exist, that's fine
        }

        res.json({ success: true, files });
      } catch (error: unknown) {
        log.error(`Memory files error: ${getErrorMessage(error)}`);
        res.status(500).json({ error: getErrorMessage(error) });
      }
    }
  );

  // ========================
  // Archive API Routes
  // ========================

  // List archived sessions
  app.get('/api/archives/sessions', authenticateToken, (req: Request, res: Response) => {
    try {
      const projectPath = req.query.project_path as string | undefined;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;

      const { sessions, total } = archiveDb.listArchivedSessions({
        projectPath,
        limit,
        offset,
      });

      res.json({ sessions, total, limit, offset, hasMore: offset + limit < total });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  // Get archived session detail with messages
  app.get('/api/archives/sessions/:sessionId', authenticateToken, (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;

      const session = archiveDb.getArchivedSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Archived session not found' });
      }

      const { messages, total, hasMore } = archiveDb.getArchivedMessages(sessionId, {
        limit,
        offset,
      });

      res.json({ session, messages, total, limit, offset, hasMore });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  // Search archived messages
  app.get('/api/archives/search', authenticateToken, (req: Request, res: Response) => {
    try {
      const query = req.query.q as string;
      if (!query) {
        return res.status(400).json({ error: 'Query parameter "q" is required' });
      }

      const projectPath = req.query.project_path as string | undefined;
      const limit = parseInt(req.query.limit as string) || 100;

      const results = archiveDb.searchArchives(query, { projectPath, limit });
      res.json({ results, total: results.length });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  // Permanently delete archived session
  app.delete(
    '/api/archives/sessions/:sessionId',
    authenticateToken,
    (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        const deleted = archiveDb.deleteArchivedSession(sessionId);
        if (!deleted) {
          return res.status(404).json({ error: 'Archived session not found' });
        }
        res.json({ success: true });
      } catch (err: unknown) {
        const error = err as Error;
        res.status(500).json({ error: error.message });
      }
    }
  );
}

/**
 * Mount catch-all route for serving React app
 * This must be called LAST to avoid blocking API routes
 */
export function mountCatchAllRoute(app: Application): void {
  // Serve React app for all other routes (excluding static files)
  app.get('*', (req: Request, res: Response) => {
    // Skip requests for static assets (files with extensions)
    if (path.extname(req.path)) {
      return res.status(404).send('Not found');
    }

    // Only serve index.html for HTML routes, not for static assets
    const indexPath = path.join(__dirname, '../../dist/index.html');

    // Check if dist/index.html exists (production build available)
    if (fs.existsSync(indexPath)) {
      // Set no-cache headers for HTML to prevent service worker issues
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(indexPath);
    } else {
      // In development, redirect to Vite dev server only if dist doesn't exist
      res.redirect(`http://localhost:${process.env.VITE_PORT || 5173}`);
    }
  });
}

// Export for backward compatibility
export { getActiveSessions, expandWorkspacePath };
