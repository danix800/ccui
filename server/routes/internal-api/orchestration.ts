import express, { Request, Response } from 'express';
import { orchestrationTasksDb } from '../../database/db.js';

// Export a factory function that creates the router with dependencies
export default function createOrchestrationRouter(dependencies) {
    const { localhostOnly } = dependencies;

    const router = express.Router();

    // ============================================================================
    // Orchestration Tasks API
    // ============================================================================

    // Create orchestration task
    router.post('/orchestration/tasks', localhostOnly, express.json(), (req, res) => {
        const { id, title, description, parentId, priority, phase, dependsOn, assignedProjectPath } = req.body;

        if (!id || !title) {
            return res.status(400).json({ error: 'id and title are required' });
        }

        console.log('[Orchestration] Creating task:', { id, title, phase });

        try {
            const result = orchestrationTasksDb.createTask(id, title, {
                parentId,
                description,
                priority,
                phase,
                dependsOn,
                assignedProjectPath
            });
            res.status(201).json({ success: true, task: result });
        } catch (error) {
            console.error('[Orchestration] Create task error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // List orchestration tasks
    router.get('/orchestration/tasks', localhostOnly, (req, res) => {
        const { parentId, status, phase, topLevelOnly } = req.query;

        try {
            const tasks = orchestrationTasksDb.listTasks({
                parentId,
                status,
                phase: phase ? parseInt(phase) : null,
                topLevelOnly: topLevelOnly === 'true'
            });
            res.json({ success: true, tasks });
        } catch (error) {
            console.error('[Orchestration] List tasks error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Get ready tasks
    router.get('/orchestration/tasks/ready', localhostOnly, (req, res) => {
        const { phase } = req.query;

        try {
            const tasks = orchestrationTasksDb.getReadyTasks(phase ? parseInt(phase) : null);
            res.json({ success: true, tasks });
        } catch (error) {
            console.error('[Orchestration] Get ready tasks error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Get orchestration stats
    router.get('/orchestration/stats', localhostOnly, (req, res) => {
        try {
            const stats = orchestrationTasksDb.getStats();
            res.json({ success: true, stats });
        } catch (error) {
            console.error('[Orchestration] Stats error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Get task by ID
    router.get('/orchestration/tasks/:taskId', localhostOnly, (req, res) => {
        const { taskId } = req.params;

        try {
            const task = orchestrationTasksDb.getTask(taskId);
            if (!task) {
                return res.status(404).json({ error: 'Task not found' });
            }
            res.json({ success: true, task });
        } catch (error) {
            console.error('[Orchestration] Get task error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Update task status
    router.put('/orchestration/tasks/:taskId', localhostOnly, express.json(), (req, res) => {
        const { taskId } = req.params;
        const { status, sessionId, result, error } = req.body;

        if (!status) {
            return res.status(400).json({ error: 'status is required' });
        }

        console.log('[Orchestration] Updating task:', { taskId, status });

        try {
            const success = orchestrationTasksDb.updateTaskStatus(taskId, status, {
                sessionId,
                result,
                error
            });

            if (!success) {
                return res.status(404).json({ error: 'Task not found' });
            }

            res.json({ success: true, message: `Task updated to ${status}` });
        } catch (err) {
            console.error('[Orchestration] Update task error:', err);
            res.status(500).json({ error: err.message });
        }
    });

    // Delete task
    router.delete('/orchestration/tasks/:taskId', localhostOnly, (req, res) => {
        const { taskId } = req.params;

        try {
            const deleted = orchestrationTasksDb.deleteTask(taskId);
            res.json({ success: true, deleted });
        } catch (error) {
            console.error('[Orchestration] Delete task error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    return router;
}