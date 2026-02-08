import express, { Request, Response, Router } from 'express';
import { getProjects, getSessions, getSessionMessages, deleteSession, deleteProject, addProjectManually } from '../../projects.js';
import type { SessionMessage } from '../../types/index.js';

interface ProjectDependencies {
    localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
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
    router.get('/projects/:projectName/sessions', localhostOnly, async (req: Request, res: Response) => {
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
    });

    // Get session messages
    router.get('/projects/:projectName/sessions/:sessionId/messages', localhostOnly, async (req: Request, res: Response) => {
        try {
            const { projectName, sessionId } = req.params;
            const limit = parseInt(req.query.limit as string) || null;
            const offset = parseInt(req.query.offset as string) || 0;
            const messages = await getSessionMessages(projectName, sessionId, limit, offset);
            res.json(messages);
        } catch (error) {
            console.error('Error fetching messages:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Delete a session
    router.delete('/projects/:projectName/sessions/:sessionId', localhostOnly, async (req: Request, res: Response) => {
        const { projectName, sessionId } = req.params;

        try {
            await deleteSession(projectName, sessionId);
            res.json({
                success: true,
                projectName,
                sessionId,
                message: 'Session deleted successfully'
            });
        } catch (error) {
            console.error('[MCP Internal] Delete session error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Delete a project
    router.delete('/projects/:projectName', localhostOnly, async (req: Request, res: Response) => {
        const { projectName } = req.params;
        const force = req.query.force === 'true';

        try {
            await deleteProject(projectName, force);
            res.json({
                success: true,
                projectName,
                message: 'Project deleted successfully'
            });
        } catch (error) {
            console.error('[MCP Internal] Delete project error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Add a project
    router.post('/projects/add', localhostOnly, express.json(), async (req: Request, res: Response) => {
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
                message: 'Project added successfully'
            });
        } catch (error) {
            console.error('[MCP Internal] Add project error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    return router;
}