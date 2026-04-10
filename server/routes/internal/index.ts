import express from 'express';

import { authenticateToken } from '@server/middleware/auth';
import createAiMasterRouter from '@server/routes/internal/ai-master';
import createArchaeologyRouter from '@server/routes/internal/archaeology';
import createArchiveRouter from '@server/routes/internal/archive';
import createKnowledgeRouter from '@server/routes/internal/knowledge';
import createMessagesRouter from '@server/routes/internal/messages';
import createNotebooksRouter from '@server/routes/internal/notebooks';
import createOrchestrationRouter from '@server/routes/internal/orchestration';
import createProjectsRouter from '@server/routes/internal/projects';
import createSessionsRouter from '@server/routes/internal/sessions';
import createTokenUsageRouter from '@server/routes/internal/token-usage';

import type { Request, Response, NextFunction, Router } from 'express';

type SessionsDependencies = Parameters<typeof createSessionsRouter>[0];
type AiMasterDependencies = Parameters<typeof createAiMasterRouter>[0];

type InternalApiDependencies = Omit<SessionsDependencies, 'localhostOnly'> &
  Omit<AiMasterDependencies, 'localhostOnly'>;

// Export a factory function that creates the router with dependencies
export default function createInternalApiRouter(dependencies: InternalApiDependencies): Router {
  const router = express.Router();

  // Helper function to check if request is from localhost
  const isLocalhost = (req: Request): boolean => {
    const ip = req.ip || req.connection.remoteAddress;
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  };

  // Middleware to ensure requests are from localhost only
  const localhostOnly = (req: Request, res: Response, next: NextFunction): void | Response => {
    if (isLocalhost(req)) {
      return next();
    }
    return res.status(403).json({ error: 'Internal API - localhost only' });
  };

  // Add localhostOnly to dependencies
  const extendedDependencies = {
    ...dependencies,
    localhostOnly,
  };

  // Mount all the sub-routers
  const projectsRouter = createProjectsRouter(extendedDependencies);
  const sessionsRouter = createSessionsRouter(extendedDependencies);
  const messagesRouter = createMessagesRouter(extendedDependencies);
  const aiMasterRouter = createAiMasterRouter(extendedDependencies);
  const orchestrationRouter = createOrchestrationRouter(extendedDependencies);
  const archiveRouter = createArchiveRouter(extendedDependencies);
  const notebooksRouter = createNotebooksRouter(extendedDependencies);
  // For token-usage routes, allow either localhost OR authenticated requests (LAN access)
  const localhostOrAuthenticated = (req: Request, res: Response, next: NextFunction): void => {
    if (isLocalhost(req)) {
      return next();
    }
    void authenticateToken(req, res, next);
  };

  const tokenUsageRouter = createTokenUsageRouter({ localhostOnly: localhostOrAuthenticated });
  const knowledgeRouter = createKnowledgeRouter(extendedDependencies);
  const archaeologyRouter = createArchaeologyRouter(extendedDependencies);

  // Use the routers
  router.use('/', projectsRouter);
  router.use('/', sessionsRouter);
  router.use('/', messagesRouter);
  router.use('/', aiMasterRouter);
  router.use('/', orchestrationRouter);
  router.use('/', archiveRouter);
  router.use('/', notebooksRouter);
  router.use('/', tokenUsageRouter);
  router.use('/', knowledgeRouter);
  router.use('/', archaeologyRouter);

  return router;
}
