import express from 'express';

import createHarnessRouter from '@server/harness/routes/harness';
import { authenticateToken } from '@server/middleware/auth';
import createActionUsageRouter from '@server/routes/internal/action-usage';
import createAiMasterRouter from '@server/routes/internal/ai-master';
import createArchaeologyRouter from '@server/routes/internal/archaeology';
import createArchiveRouter from '@server/routes/internal/archive';
import createCodeIntelligenceRouter from '@server/routes/internal/code-intelligence';
import createContextEfficiencyRouter from '@server/routes/internal/context-efficiency';
import createKnowledgeRouter from '@server/routes/internal/knowledge';
import createMcpToolsRouter from '@server/routes/internal/mcp-tools';
import createMessagesRouter from '@server/routes/internal/messages';
import createNotebooksRouter from '@server/routes/internal/notebooks';
import createNotificationsRouter from '@server/routes/internal/notifications';
import createOrchestrationRouter from '@server/routes/internal/orchestration';
import createProjectsRouter from '@server/routes/internal/projects';
import createResponseMetricsRouter from '@server/routes/internal/response-metrics';
import createScheduledTasksRouter from '@server/routes/internal/scheduled-tasks';
import createSchedulerRouter from '@server/routes/internal/scheduler';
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

  // Allow either localhost (MCP/CLI) OR authenticated requests (LAN access)
  const localhostOrAuthenticated = (req: Request, res: Response, next: NextFunction): void => {
    if (isLocalhost(req)) {
      return next();
    }
    void authenticateToken(req, res, next);
  };

  const authDeps = { ...dependencies, localhostOnly: localhostOrAuthenticated };

  // Mount all the sub-routers
  const projectsRouter = createProjectsRouter(authDeps);
  const sessionsRouter = createSessionsRouter(authDeps);
  const messagesRouter = createMessagesRouter(authDeps);
  const aiMasterRouter = createAiMasterRouter(authDeps);
  const orchestrationRouter = createOrchestrationRouter(authDeps);
  const archiveRouter = createArchiveRouter(authDeps);
  const notebooksRouter = createNotebooksRouter(authDeps);
  const notificationsRouter = createNotificationsRouter(authDeps);
  const tokenUsageRouter = createTokenUsageRouter(authDeps);
  const knowledgeRouter = createKnowledgeRouter(authDeps);
  const archaeologyRouter = createArchaeologyRouter(authDeps);
  const harnessRouter = createHarnessRouter(authDeps);
  const contextEfficiencyRouter = createContextEfficiencyRouter(authDeps);
  const codeIntelligenceRouter = createCodeIntelligenceRouter(authDeps);
  const mcpToolsRouter = createMcpToolsRouter(authDeps);
  const actionUsageRouter = createActionUsageRouter(authDeps);
  const responseMetricsRouter = createResponseMetricsRouter(authDeps);
  const scheduledTasksRouter = createScheduledTasksRouter(authDeps);
  const schedulerRouter = createSchedulerRouter(authDeps);

  // Use the routers
  router.use('/', projectsRouter);
  router.use('/', sessionsRouter);
  router.use('/', messagesRouter);
  router.use('/', aiMasterRouter);
  router.use('/', orchestrationRouter);
  router.use('/', archiveRouter);
  router.use('/', notebooksRouter);
  router.use('/', notificationsRouter);
  router.use('/', tokenUsageRouter);
  router.use('/', knowledgeRouter);
  router.use('/', archaeologyRouter);
  router.use('/', harnessRouter);
  router.use('/', contextEfficiencyRouter);
  router.use('/', codeIntelligenceRouter);
  router.use('/', mcpToolsRouter);
  router.use('/', actionUsageRouter);
  router.use('/', responseMetricsRouter);
  router.use('/', scheduledTasksRouter);
  router.use('/', schedulerRouter);

  return router;
}
