import express, { Request, Response, NextFunction, Router } from 'express';
import createProjectsRouter from './projects.js';
import createSessionsRouter from './sessions.js';
import createMessagesRouter from './messages.js';
import createAiMasterRouter from './ai-master.js';
import createOrchestrationRouter from './orchestration.js';

interface InternalApiDependencies {
    [key: string]: any;
}

// Export a factory function that creates the router with dependencies
export default function createInternalApiRouter(dependencies: InternalApiDependencies): Router {
    const router = express.Router();

    // Helper function to check if request is from localhost
    const isLocalhost = (req: Request): boolean => {
        const ip = req.ip || (req.connection as any)?.remoteAddress;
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
        localhostOnly
    };

    // Mount all the sub-routers
    const projectsRouter = createProjectsRouter(extendedDependencies);
    const sessionsRouter = createSessionsRouter(extendedDependencies);
    const messagesRouter = createMessagesRouter(extendedDependencies);
    const aiMasterRouter = createAiMasterRouter(extendedDependencies);
    const orchestrationRouter = createOrchestrationRouter(extendedDependencies);

    // Use the routers
    router.use('/', projectsRouter);
    router.use('/', sessionsRouter);
    router.use('/', messagesRouter);
    router.use('/', aiMasterRouter);
    router.use('/', orchestrationRouter);

    return router;
}