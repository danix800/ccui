import express from 'express';

import { orchestrationTasksDb } from '@server/database/db';
import { parseEvaluationReport } from '@server/evaluator/report-parser';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface OrchestrationDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

// Export a factory function that creates the router with dependencies
export default function createOrchestrationRouter(dependencies: OrchestrationDependencies): Router {
  const { localhostOnly } = dependencies;

  const router = express.Router();

  const log = createLogger(import.meta.url);

  // ============================================================================
  // Orchestration Tasks API
  // ============================================================================

  // Create orchestration task
  router.post(
    '/orchestration/tasks',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      const { id, title, description, parentId, priority, phase, dependsOn, assignedProjectPath } =
        req.body;

      if (!id || !title) {
        return res.status(400).json({ error: 'id and title are required' });
      }

      log.info('Orchestration: Creating task:', { id, title, phase });

      try {
        const result = orchestrationTasksDb.createTask(id, title, {
          parentId,
          description,
          priority,
          phase,
          dependsOn,
          assignedProjectPath,
        });
        res.status(201).json({ success: true, task: result });
      } catch (error) {
        log.error('Orchestration: Create task error:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // List orchestration tasks
  router.get('/orchestration/tasks', localhostOnly, (req: Request, res: Response) => {
    const { parentId, status, phase, topLevelOnly } = req.query;

    try {
      const tasks = orchestrationTasksDb.listTasks({
        parentId: parentId as string,
        status: status as string,
        phase: phase ? parseInt(phase as string) : null,
        topLevelOnly: topLevelOnly === 'true',
      });
      res.json({ success: true, tasks });
    } catch (error) {
      log.error('Orchestration: List tasks error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Get ready tasks
  router.get('/orchestration/tasks/ready', localhostOnly, (req: Request, res: Response) => {
    const { phase } = req.query;

    try {
      const tasks = orchestrationTasksDb.getReadyTasks(phase ? parseInt(phase as string) : null);
      res.json({ success: true, tasks });
    } catch (error) {
      log.error('Orchestration: Get ready tasks error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Get orchestration stats
  router.get('/orchestration/stats', localhostOnly, (req: Request, res: Response) => {
    try {
      const stats = orchestrationTasksDb.getStats();
      res.json({ success: true, stats });
    } catch (error) {
      log.error('Orchestration: Stats error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Get task by ID
  router.get('/orchestration/tasks/:taskId', localhostOnly, (req: Request, res: Response) => {
    const { taskId } = req.params;

    try {
      const task = orchestrationTasksDb.getTask(taskId);
      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }
      res.json({ success: true, task });
    } catch (error) {
      log.error('Orchestration: Get task error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Update task status
  router.put(
    '/orchestration/tasks/:taskId',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      const { taskId } = req.params;
      const { status, sessionId, result, error } = req.body;

      if (!status) {
        return res.status(400).json({ error: 'status is required' });
      }

      log.info('Orchestration: Updating task:', { taskId, status });

      try {
        const success = orchestrationTasksDb.updateTaskStatus(taskId, status, {
          sessionId,
          result,
          error,
        });

        if (!success) {
          return res.status(404).json({ error: 'Task not found' });
        }

        res.json({ success: true, message: `Task updated to ${status}` });
      } catch (err) {
        log.error('Orchestration: Update task error:', { err });
        res.status(500).json({ error: (err as Error).message });
      }
    }
  );

  // Delete task
  router.delete('/orchestration/tasks/:taskId', localhostOnly, (req: Request, res: Response) => {
    const { taskId } = req.params;

    try {
      const deleted = orchestrationTasksDb.deleteTask(taskId);
      res.json({ success: true, deleted });
    } catch (error) {
      log.error('Orchestration: Delete task error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // Evaluator Report API
  // ============================================================================

  // Parse evaluation report and return structured feedback
  router.post(
    '/orchestration/parse-evaluator-report',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      const { report } = req.body;

      if (!report) {
        return res.status(400).json({ error: 'report is required' });
      }

      try {
        const parsed = parseEvaluationReport(report);
        res.json({ success: true, parsed });
      } catch (error) {
        log.error('Parse evaluation report error:', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
