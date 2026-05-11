import express from 'express';

import { archiveDb } from '@server/database/archive';
import { db } from '@server/database/connection';
import { sessionLinksDb } from '@server/database/knowledge';
import { messageIndexDb, sessionMetadataDb } from '@server/database/sessions';
import {
  getProjects,
  getSessions,
  getSessionMessages,
  deleteSession,
  deleteProject,
  addProjectManually,
} from '@server/projects';
import { getSessionChangedFiles } from '@server/projects/changed-files';
import {
  getSessionOutline,
  getSessionOutlineTree,
  getSessionRawEntries,
} from '@server/projects/claude-sessions';
import { extractProjectDirectory } from '@server/projects/discovery';
import appSessionRepository from '@server/repositories/app-session';
import appSessionService from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

import type { OutlineDetail } from '@shared/models/api/messages';
import type { Request, Response, Router } from 'express';

interface ProjectDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

/**
 * Derive an archive title from the first user message.
 */
function deriveArchiveTitle(messages: Array<{ role?: string; content?: string }>): string | null {
  const firstUser = messages.find((m) => m.role === 'human' || m.role === 'user');
  if (!firstUser?.content) return null;
  const text = firstUser.content.trim();
  return text.length > 120 ? text.slice(0, 120) + '...' : text;
}

/**
 * Archive a single session before deletion. Silently skips if already archived.
 */
function archiveSessionBeforeDelete(
  providerSessionId: string,
  appSession: {
    project_path?: string;
    provider?: string;
    title?: string | null;
    summary?: string | null;
    message_count?: number;
    created_at?: string | null;
    last_activity?: string | null;
  } | null,
  projectName: string
): void {
  try {
    const { messages: indexedMessages } = messageIndexDb.getMessagesBySession(providerSessionId, {
      limit: null,
    });
    const metadata = sessionMetadataDb.getSessionMetadata(providerSessionId);

    archiveDb.archiveSession({
      sessionId: providerSessionId,
      projectPath: appSession?.project_path || projectName.replace(/-/g, '/'),
      provider: appSession?.provider || 'claude',
      title: appSession?.title || deriveArchiveTitle(indexedMessages) || null,
      summary: appSession?.summary || null,
      model: metadata?.model || null,
      messageCount: appSession?.message_count || indexedMessages.length,
      createdAt: appSession?.created_at || null,
      lastActivity: appSession?.last_activity || null,
      messages: indexedMessages.map((m) => ({
        message_id: m.message_id,
        role: m.role,
        content: m.content,
        created_at: m.created_at,
      })),
    });
  } catch (err: unknown) {
    const sqliteErr = err as { code?: string };
    // UNIQUE constraint = already archived, safe to skip
    if (sqliteErr.code !== 'SQLITE_CONSTRAINT_UNIQUE') {
      throw err;
    }
  }
}

/**
 * Resolve a session ID that may be in app-{uuid} format to the raw provider
 * session ID expected by the Claude provider JSONL files.
 */
async function resolveToProviderSessionId(sessionId: string): Promise<string> {
  if (!sessionId.startsWith('app-')) {
    return sessionId;
  }
  const providerSessionId = await appSessionService.resolveProviderSessionIdByAppSession(sessionId);
  return providerSessionId ?? sessionId;
}

// Export a factory function that creates the router with dependencies
export default function createProjectsRouter(dependencies: ProjectDependencies): Router {
  const { localhostOnly } = dependencies;

  const router = express.Router();

  const log = createLogger(import.meta.url);

  // ============================================================================
  // Project Management Routes
  // ============================================================================

  // List all projects
  router.get('/projects', localhostOnly, async (req: Request, res: Response) => {
    try {
      const projects = await getProjects();
      res.json(projects);
    } catch (error) {
      log.error('Error fetching projects:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Get sessions for a project
  router.get(
    '/projects/:projectName/sessions',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName } = req.params;
        const limit = parseInt(req.query.limit as string) || 20;
        const offset = parseInt(req.query.offset as string) || 0;
        const sessions = await getSessions(projectName, limit, offset);
        res.json(sessions);
      } catch (error) {
        log.error('Error fetching sessions:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get session messages (MCP-facing endpoint)
  // Exclude sidechain (agent sub-conversation) messages: the MCP layer
  // paginates with messages[-limit:] which breaks when sidechain messages
  // inflate the response far beyond the requested limit.
  router.get(
    '/projects/:projectName/sessions/:sessionId/messages',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName, sessionId: rawSessionId } = req.params;
        const limit = parseInt(req.query.limit as string) || null;
        const offset = parseInt(req.query.offset as string) || 0;
        const direction = (req.query.direction as string) === 'asc' ? 'asc' : 'desc';
        const conversationOnly = req.query.conversationOnly !== 'false';
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        const messages = await getSessionMessages(projectName, sessionId, limit, offset, {
          excludeSidechain: true,
          conversationOnly,
          direction: direction as 'asc' | 'desc',
        });
        res.json(messages);
      } catch (error) {
        log.error('Error fetching messages:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get session outline
  router.get(
    '/projects/:projectName/sessions/:sessionId/outline',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName, sessionId: rawSessionId } = req.params;
        const detail = (req.query.detail as string) || 'user_only';
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        const outline = await getSessionOutline(projectName, sessionId, detail as OutlineDetail);
        res.json(outline);
      } catch (error) {
        log.error('Error fetching session outline:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get session outline tree (forest view — Phase 2)
  router.get(
    '/projects/:projectName/sessions/:sessionId/outline/tree',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName, sessionId: rawSessionId } = req.params;
        const detail = (req.query.detail as string) || 'full';
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        const forest = await getSessionOutlineTree(projectName, sessionId, detail as OutlineDetail);
        res.json(forest);
      } catch (error) {
        log.error('Error fetching session outline tree:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get raw JSONL entries (debugging view)
  router.get(
    '/projects/:projectName/sessions/:sessionId/outline/raw',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName, sessionId: rawSessionId } = req.params;
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        const file = (req.query.file as string) || 'main';
        const types = req.query.types ? (req.query.types as string).split(',') : undefined;
        const offset = parseInt(req.query.offset as string) || 0;
        const limit = parseInt(req.query.limit as string) || 200;
        const result = await getSessionRawEntries(projectName, sessionId, {
          file,
          types,
          offset,
          limit,
        });
        res.json(result);
      } catch (error) {
        log.error('Error fetching raw JSONL entries:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get session changed files (from file-history-snapshot entries)
  router.get(
    '/projects/:projectName/sessions/:sessionId/outline/changed-files',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName, sessionId: rawSessionId } = req.params;
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        const result = await getSessionChangedFiles(projectName, sessionId);
        res.json(result);
      } catch (error) {
        log.error('Error fetching session changed files:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Delete a session
  router.delete(
    '/projects/:projectName/sessions/:sessionId',
    localhostOnly,
    async (req: Request, res: Response) => {
      const { projectName, sessionId: rawSessionId } = req.params;

      try {
        // Archive before delete
        const appSession = await appSessionService.getAppSessionById(rawSessionId);
        const providerSessionId = appSession?.provider_session_id || rawSessionId;
        try {
          archiveSessionBeforeDelete(providerSessionId, appSession, projectName);
        } catch (archiveErr) {
          log.error('Failed to archive session before delete:', { err: archiveErr });
          return res.status(500).json({
            error: 'Failed to archive session before deletion. Session was NOT deleted.',
          });
        }

        // Clean up session-scoped knowledge entries.
        // Uses rawSessionId (the app_session_id, e.g. app-<uuid>) because that's
        // what agents use as the scope key when saving via save_knowledge.
        try {
          db.prepare('DELETE FROM knowledge_entries WHERE scope = ?').run(
            `session:${rawSessionId}`
          );
          sessionLinksDb.deleteSessionLinks(rawSessionId);
        } catch (cleanupErr) {
          log.warn('Failed to clean up session-scoped knowledge:', { err: cleanupErr });
        }

        const sessionId = await resolveToProviderSessionId(rawSessionId);
        await deleteSession(projectName, sessionId);
        res.json({
          success: true,
          projectName,
          sessionId: rawSessionId,
          message: 'Session deleted successfully',
        });
      } catch (error) {
        log.error('Delete session error:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Delete a project
  router.delete('/projects/:projectName', localhostOnly, async (req: Request, res: Response) => {
    const { projectName } = req.params;
    const force = req.query.force === 'true';

    try {
      // Archive all sessions before project delete
      if (force) {
        try {
          let projectPath: string;
          try {
            projectPath = await extractProjectDirectory(projectName);
          } catch {
            projectPath = projectName.replace(/-/g, '/');
          }
          const sessions = await appSessionRepository.findByProject(projectPath);

          for (const session of sessions) {
            const providerSessionId = session.provider_session_id || session.app_session_id;
            try {
              archiveSessionBeforeDelete(providerSessionId, session, projectName);
            } catch (archiveErr) {
              const archErrMsg = (archiveErr as Error).message || '';
              log.error(`Failed to archive session ${providerSessionId}:`, {
                err: archiveErr,
                isFts5: archErrMsg.includes('SQL logic error') || archErrMsg.includes('fts5'),
              });
              // FTS5 errors during archiving should not block project deletion
              if (
                archErrMsg.includes('SQL logic error') ||
                archErrMsg.includes('fts5') ||
                archErrMsg.includes('database disk image is malformed')
              ) {
                log.warn(
                  `Skipping archive for session ${providerSessionId} due to FTS5 error, proceeding with deletion`
                );
              } else {
                return res.status(500).json({
                  error: `Failed to archive session ${providerSessionId}. Project was NOT deleted.`,
                });
              }
            }
            // Clean up session-scoped knowledge entries
            try {
              db.prepare('DELETE FROM knowledge_entries WHERE scope = ?').run(
                `session:${session.app_session_id}`
              );
              sessionLinksDb.deleteSessionLinks(session.app_session_id);
            } catch (cleanupErr) {
              log.warn('Failed to clean up session-scoped knowledge:', { err: cleanupErr });
            }
          }
        } catch (listErr) {
          log.error('Failed to list sessions for archiving:', { err: listErr });
          return res.status(500).json({
            error: 'Failed to list sessions for archiving. Project was NOT deleted.',
          });
        }
      }

      await deleteProject(projectName, force);
      res.json({
        success: true,
        projectName,
        message: 'Project deleted successfully',
      });
    } catch (error) {
      log.error('Delete project error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Add a project
  router.post(
    '/projects/add',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      const { path: projectPath, displayName } = req.body;

      if (!projectPath) {
        return res.status(400).json({ error: 'Project path is required' });
      }

      try {
        const project = await addProjectManually(projectPath.trim(), displayName);
        res.json({
          success: true,
          projectName: project.name,
          displayName: project.displayName,
          path: project.fullPath || projectPath,
          message: 'Project added successfully',
        });
      } catch (error) {
        log.error('Add project error:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
