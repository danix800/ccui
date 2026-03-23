import express from 'express';

import {
  getProjects,
  getSessions,
  getSessionMessages,
  deleteSession,
  deleteProject,
  addProjectManually,
} from '@server/projects';
import {
  getSessionOutline,
  getSessionOutlineTree,
  getSessionRawEntries,
} from '@server/projects/claude-sessions';
import appSessionService from '@server/services/app-session-service';

import type { OutlineDetail } from '@shared/models/api/messages';
import type { Request, Response, Router } from 'express';

interface ProjectDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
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

  // ============================================================================
  // Project Management Routes
  // ============================================================================

  // List all projects
  router.get('/projects', localhostOnly, async (req: Request, res: Response) => {
    try {
      const projects = await getProjects();
      res.json(projects);
    } catch (error) {
      console.error('Error fetching projects:', error);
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
        console.error('Error fetching sessions:', error);
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Get session messages
  router.get(
    '/projects/:projectName/sessions/:sessionId/messages',
    localhostOnly,
    async (req: Request, res: Response) => {
      try {
        const { projectName, sessionId: rawSessionId } = req.params;
        const limit = parseInt(req.query.limit as string) || null;
        const offset = parseInt(req.query.offset as string) || 0;
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        const messages = await getSessionMessages(projectName, sessionId, limit, offset);
        res.json(messages);
      } catch (error) {
        console.error('Error fetching messages:', error);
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
        console.error('Error fetching session outline:', error);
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
        console.error('Error fetching session outline tree:', error);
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
        console.error('Error fetching raw JSONL entries:', error);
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
        const sessionId = await resolveToProviderSessionId(rawSessionId);
        await deleteSession(projectName, sessionId);
        res.json({
          success: true,
          projectName,
          sessionId: rawSessionId,
          message: 'Session deleted successfully',
        });
      } catch (error) {
        console.error('[MCP Internal] Delete session error:', error);
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // Delete a project
  router.delete('/projects/:projectName', localhostOnly, async (req: Request, res: Response) => {
    const { projectName } = req.params;
    const force = req.query.force === 'true';

    try {
      await deleteProject(projectName, force);
      res.json({
        success: true,
        projectName,
        message: 'Project deleted successfully',
      });
    } catch (error) {
      console.error('[MCP Internal] Delete project error:', error);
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
        console.error('[MCP Internal] Add project error:', error);
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
